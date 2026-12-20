/**
 * pnpm assets:compose-players — build the player bodies (issue #136) from the fetched Quaternius
 * sources (`pnpm assets:fetch` first):
 *
 *   assets-src/core/models/player-male.glb
 *   assets-src/core/models/player-female.glb
 *
 * Then `pnpm assets:optimize` compresses them into the client's public assets. See
 * `player-bodies.ts` for how the bodies and the shared hair are put together.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Document } from '@gltf-transform/core';
import { createIO } from './optimize';
import {
  addHeadMount,
  addPiece,
  boundsOf,
  type Box,
  dropPrimitives,
  extractHeadSpace,
  filterParts,
  findMeshNode,
  fingerShift,
  headBox,
  type HeadBox,
  mergePieces,
  normalizePiece,
  type Piece,
  renameMaterials,
  renameNodes,
  shell,
  slotMaterial,
  unionBox,
  type Vec3,
} from './player-bodies';

const root = fileURLToPath(new URL('../../../assets-src/', import.meta.url));
const SOURCES = join(root, '.sources/quaternius');

/** Shared material names, so both bodies use one colour-slot map in the client. */
const MALE_MATERIALS = {
  LightBrown: 'Top',
  LightBlue: 'Bottom',
  Red_Dark: 'Shoes',
  White: 'ShoeTrim',
} as const;
const FEMALE_MATERIALS = {
  White: 'Top',
  Orange: 'Bottom',
  Grey: 'Shoes',
  Hair_Brown: 'Eyebrows',
  Brown: 'Eye',
} as const;

interface BodyRecipe {
  source: string;
  out: string;
  /** The head's own hair, removed (hair comes from the shared list). */
  hair: readonly string[];
  materials: Readonly<Record<string, string>>;
  joints: Readonly<Record<string, string>>;
  /**
   * Graft the men's bald cranium onto this head as skin (the women's heads are modelled open
   * under the hair, so a bald or close-cropped head needs a scalp).
   */
  scalp?: boolean;
}

const BODIES: readonly BodyRecipe[] = [
  {
    source: 'modular_men/Casual2.glb',
    out: 'core/models/player-male.glb',
    hair: ['Hair'],
    materials: MALE_MATERIALS,
    joints: {},
  },
  {
    source: 'modular_women/Casual.glb',
    out: 'core/models/player-female.glb',
    hair: ['Hair_Blond'],
    materials: FEMALE_MATERIALS,
    joints: fingerShift(),
    scalp: true,
  },
];

interface PieceSource {
  source: string;
  materials: readonly string[];
  /** Keep only connected parts whose centroid (unit head box) passes this test. */
  keep?: (c: Vec3) => boolean;
}

interface PieceRecipe {
  /** Node name in the GLB; the client's part map refers to it. */
  name: string;
  slot: 'Hair' | 'FacialHair';
  from: readonly PieceSource[];
  /** Final touches in unit head-box space. */
  shape?: (p: Piece) => Piece;
}

/** Facial hair sits low and in front; scalp hair above or behind. */
/** Brow height in the unit head box: a crop's hairline. */
const BROW = 0.02;

const isFacial = (c: Vec3) => c[1] < -0.05 && c[2] > 0.05;

/**
 * Agent's choice (issue #136): which source hair becomes which style.
 * Every style is one entry, used by both bodies.
 */
export const PIECES: readonly PieceRecipe[] = [
  {
    // A close crop: the bald scalp of the men's base head, lifted a few millimetres.
    name: 'Hair_BUZZ',
    slot: 'Hair',
    from: [{ source: 'modular_men/Casual2.glb', materials: ['Skin'] }],
    shape: (p) => shell(p, (v) => v[1] > BROW && !(v[2] > 0.3 && v[1] < 0.28), 0.02),
  },
  {
    name: 'Hair_SHORT',
    slot: 'Hair',
    from: [{ source: 'modular_men/Casual.glb', materials: ['Hair'] }],
  },
  {
    name: 'Hair_MESSY',
    slot: 'Hair',
    from: [{ source: 'modular_men/Beach.glb', materials: ['Hair'] }],
  },
  {
    name: 'Hair_PONYTAIL',
    slot: 'Hair',
    from: [{ source: 'modular_men/Casual2.glb', materials: ['Hair'] }],
  },
  {
    name: 'Hair_BUN',
    slot: 'Hair',
    from: [{ source: 'modular_women/Formal.glb', materials: ['Red'] }],
  },
  {
    name: 'Hair_LONG',
    slot: 'Hair',
    from: [{ source: 'modular_women/Soldier.glb', materials: ['Hair_Brown'] }],
  },
  {
    name: 'FacialHair_MUSTACHE',
    slot: 'FacialHair',
    from: [{ source: 'modular_men/Worker.glb', materials: ['Moustache'] }],
  },
  {
    name: 'FacialHair_BEARD',
    slot: 'FacialHair',
    from: [{ source: 'modular_men/Adventurer.glb', materials: ['Hair'], keep: isFacial }],
  },
  {
    name: 'FacialHair_FULL_BEARD',
    slot: 'FacialHair',
    from: [{ source: 'modular_men/King.glb', materials: ['Hair_White'], keep: isFacial }],
  },
];

/** The bounds of a source head's skin, in head-bone space. */
function skinBounds(doc: Document): Box {
  return boundsOf(extractHeadSpace(findMeshNode(doc, '_Head'), ['Skin']).positions);
}

/** Sources come in packs (`modular_men/…`) that share one base head. */
const packOf = (source: string) => source.split('/')[0]!;

/**
 * Per-pack correction of the head box, in unit head-box space (agent's choice, tuned by eye on
 * the turntable). The men's heads are complete skulls, so their skin bounds are the true head.
 * The women's are open behind the hairline, so their bounds stop at the forehead; this fit
 * places the men's cranium (the common head space) on the women's face.
 */
const PACK_FIT: Readonly<Record<string, { scale: Vec3; offset: Vec3 }>> = {
  modular_women: { scale: [1.06, 1.06, 1.06], offset: [0, 0.06, 0.06] },
};

/** The bald cranium of the men's base head, in unit head-box space: crown, sides and back. */
const SCALP = { source: 'modular_men/Casual2.glb', above: -0.35, front: 0.42 };

export async function composePlayers(log = console.log): Promise<void> {
  const io = await createIO();
  const read = (path: string) => io.read(join(SOURCES, path));

  // One head box per pack: the union of its heads' skin (hair, hats and helmets cut different
  // parts of the skull away, so any one head may be missing its crown, ears or back).
  const sources = new Set([
    ...BODIES.map((b) => b.source),
    ...PIECES.flatMap((p) => p.from.map((f) => f.source)),
  ]);
  const packBounds = new Map<string, Box[]>();
  for (const source of sources) {
    const list = packBounds.get(packOf(source)) ?? [];
    list.push(skinBounds(await read(source)));
    packBounds.set(packOf(source), list);
  }
  const boxOf = (source: string): HeadBox => {
    const box = headBox(unionBox(packBounds.get(packOf(source))!));
    const fit = PACK_FIT[packOf(source)];
    if (!fit) return box;
    return {
      center: [0, 1, 2].map((a) => box.center[a]! + fit.offset[a]! * box.size[a]!) as Vec3,
      size: [0, 1, 2].map((a) => box.size[a]! * fit.scale[a]!) as Vec3,
    };
  };
  const scalpDoc = await read(SCALP.source);
  const scalp = shell(
    normalizePiece(
      extractHeadSpace(findMeshNode(scalpDoc, '_Head'), ['Skin']),
      boxOf(SCALP.source),
    ),
    (v) => v[1] > SCALP.above && v[2] < SCALP.front,
    0,
  );

  const pieces: { recipe: PieceRecipe; piece: Piece }[] = [];
  for (const recipe of PIECES) {
    const parts: Piece[] = [];
    for (const src of recipe.from) {
      const doc = await read(src.source);
      const head = findMeshNode(doc, '_Head');
      let part = normalizePiece(extractHeadSpace(head, src.materials), boxOf(src.source));
      if (src.keep) part = filterParts(part, src.keep);
      parts.push(part);
    }
    let piece = mergePieces(parts);
    if (recipe.shape) piece = recipe.shape(piece);
    pieces.push({ recipe, piece });
    log(`${recipe.name}: ${piece.indices.length / 3} triangles`);
  }

  for (const body of BODIES) {
    const doc = await read(body.source);
    const box = boxOf(body.source);
    dropPrimitives(findMeshNode(doc, '_Head'), body.hair);
    renameMaterials(doc, body.materials);
    renameNodes(doc, body.joints);
    const mount = addHeadMount(doc, box);
    const hair = slotMaterial(doc, 'Hair', [0.07, 0.03, 0.01]);
    const facialHair = slotMaterial(doc, 'FacialHair', [0.07, 0.03, 0.01]);
    if (body.scalp) {
      const skin = doc
        .getRoot()
        .listMaterials()
        .find((m) => m.getName() === 'Skin');
      if (!skin) throw new Error(`${body.source} has no Skin material`);
      addPiece(doc, mount, 'Scalp', scalp, skin);
    }
    for (const { recipe, piece } of pieces) {
      addPiece(doc, mount, recipe.name, piece, recipe.slot === 'Hair' ? hair : facialHair);
    }
    const out = join(root, body.out);
    await mkdir(dirname(out), { recursive: true });
    await io.write(out, doc);
    log(`${body.out}: head box centre ${fmt(box.center)}, size ${fmt(box.size)}`);
  }
}

const fmt = (v: Vec3) => v.map((x) => x.toFixed(3)).join(' ');

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await composePlayers();
}
