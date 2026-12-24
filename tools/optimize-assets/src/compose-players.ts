/**
 * pnpm assets:compose-players — build the player bodies (issue #136) from the fetched Quaternius
 * sources (`pnpm assets:fetch` first):
 *
 *   assets-src/core/models/player-male.glb
 *   assets-src/core/models/player-female.glb
 *
 * The bodies are composed with their source proportions into `assets-src/.sources/composed/`, then
 * given adult ones (`proportion-players.ts`, issue #257).
 *
 * Then `pnpm assets:optimize` compresses them into the client's public assets. See
 * `player-bodies.ts` for how the bodies and the shared hair are put together.
 */
import { mkdir, readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Document, Material, Node } from '@gltf-transform/core';
import {
  type DetailRegion,
  HAND_JOINTS,
  refineSkinnedNode,
  skinnedMeshNodes,
  sourceTriangles,
} from './body-refine';
import { DEFAULT_SCULPT, sculptHead } from './head-sculpt';
import {
  addTexturedPiece,
  HAIR_OPTIONS,
  shellStack,
  smoothPiece,
  withHairFlow,
} from './hair-shells';
import { addHairPiece, type CardPiece, Envelope } from './hair-cards';
import { sculptHair, type SculptStyle, Skull } from './hair-sculpt';
import { SCULPT_STYLES } from './hair-styles';
import { type FaceFrame, hm08Face, loadBaseHead, parseObj } from './mh-head';
import { createIO } from './optimize';
import { COMPOSED, proportionPlayers } from './proportion-players';
import { DEFAULT_REFINE } from './smooth-mesh';
import {
  addHeadMount,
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
  tuckUnderHead,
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
/** MakeHuman's CC0 hm08 base mesh: the faces' anatomy (mh-head.ts). */
const BASE_MESH = join(root, '.sources/makehuman/base.obj');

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
  /** Which face this body gets (mh-head.ts). */
  face: FaceFrame;
}

const BODIES: readonly BodyRecipe[] = [
  {
    source: 'modular_men/Casual2.glb',
    out: 'core/models/player-male.glb',
    hair: ['Hair'],
    materials: MALE_MATERIALS,
    joints: {},
    face: 'masculine',
  },
  {
    source: 'modular_women/Casual.glb',
    out: 'core/models/player-female.glb',
    hair: ['Hair_Blond'],
    materials: FEMALE_MATERIALS,
    joints: fingerShift(),
    scalp: true,
    face: 'feminine',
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
  slot: 'Hair' | 'FacialHair' | 'Stubble';
  from: readonly PieceSource[];
  /** Final touches in unit head-box space. */
  shape?: (p: Piece, mouth?: Mouth) => Piece;
  /**
   * Lay a hair-coloured cap (the men's cranium where `keep` holds, pushed out by `offset`) under
   * the strands, so skin never shows between them from any side.
   */
  cap?: { offset: number; keep: (v: Vec3) => boolean };
  /**
   * This piece sits on the upper lip: its centre places every facial hair piece on the new face
   * (they were cut from source heads that had no mouth).
   */
  lip?: boolean;
  /** Sculpt this scalp style as one solid (hair-sculpt.ts) from its envelope. */
  sculpt?: SculptStyle;
  /** No shell layers (a close crop lies flat on the scalp). */
  flat?: boolean;
  /**
   * Shape each body's own head skin instead of `from` (a layer that has to hug that face, so
   * the style looks the same on both bodies). `shape` then also gets the mouth, in the unit
   * head box.
   */
  ownSkin?: boolean;
}

/** Facial hair sits low and in front; scalp hair above or behind. */
/** Brow height in the unit head box: a crop's hairline. */
const BROW = 0.02;

const isFacial = (c: Vec3) => c[1] < -0.05 && c[2] > 0.05;

/** The mouth's lip line in the unit head box (from the sculpted face). */
interface Mouth {
  center: Vec3;
  halfWidth: number;
}

/**
 * Where stubble grows: below the cheekbones, in front of the ears, but not on the lips (an
 * ellipse around the lip line, a little wider than the mouth).
 */
const isJaw = (mouth?: Mouth) => (v: Vec3) =>
  v[1] < STUBBLE.top &&
  v[1] > STUBBLE.bottom &&
  v[2] > STUBBLE.back &&
  !(
    mouth &&
    ((v[0] - mouth.center[0]) / (mouth.halfWidth * 1.1)) ** 2 +
      ((v[1] - mouth.center[1]) / (mouth.halfWidth * 0.5)) ** 2 <
      1
  );
const STUBBLE = { top: -0.15, bottom: -0.75, back: 0.05 };
/** Stubble's opacity over the skin (agent's choice): a shadow, not a beard. */
const STUBBLE_ALPHA = 0.4;
/**
 * Triangle budget (agent's choice within the art direction's 10–14k per player character; ADR
 * 0019): faces come first, because players see them up close. The smoothed body ends at about
 * 4.3–4.8k (refined to 1.1× its source; most of it is under clothing), the face at about 4.6k
 * plus eyes and brows (its outline tessellated smooth), carded hair at 2,850 and a facial-hair
 * base at 650 (doubled by its shell layer), so the heaviest look stays within 14k.
 */
const BODY_GROWTH = 1.1;
/**
 * The hands' own budget (issue #211, agent's choice within ADR 0019's 14k): the close-up camera
 * sees the flashlight hand from centimetres away, so the hands get about 1,100 triangles each
 * (from about 750) and a masked smoothing pass that rounds the source's boxy palm and fingers,
 * with folds painted across the knuckles and finger joints and grooves between the fingers. The body grows by `HAND_EXTRA` over
 * its 1.1× to pay for part of it; the rest comes from the torso, forearms and the clothing
 * below, which the close-up never frames.
 */
const HANDS: DetailRegion = {
  joints: HAND_JOINTS,
  triangles: 2200,
  relax: 40,
  crease: 0.3,
  grooves: 0.8,
};
const HAND_EXTRA = 310;
/**
 * Shoes and trousers (issue #211): refined to their source count, with the error the gameplay
 * camera allows (it never frames them closer than about a metre). They pay for `HAND_EXTRA`.
 */
const CLOTHING_GROWTH = 1.0;
const CLOTHING_ERROR = 0.05;
/**
 * A sculpted scalp-hair style's triangles (agent's choice, ADR 0019): the sculpt is reduced to
 * this, under the 3,200 cap, so the heaviest look stays within 14k.
 */
const HAIR_TRIANGLES = 2650;
/** A long-hair cap's share of its style's base triangles. */
const CAP_TRIANGLES = 450;
const BASE_TRIANGLES: Record<PieceRecipe['slot'], number> = {
  Hair: 1600,
  FacialHair: 650,
  Stubble: 1000,
};
/** Stubble texture repeats around the head (agent's choice): fine, short growth. */
const STUBBLE_REPEAT = 28;

/** A close crop's coverage of the cranium: above the brow, clear of the forehead. */
const isCropped = (v: Vec3) => v[1] > BROW && !(v[2] > 0.3 && v[1] < 0.28);

/**
 * A closed cap under a style's strands (issue #151): the source hair is loose cards, and with
 * smoothing the gaps between them showed the scalp. Sunk just under the strands.
 */
const UNDER_CAP = { offset: 0.01, keep: isCropped };

/**
 * Agent's choice (issue #136): which source hair becomes which style.
 * Every style is one entry, used by both bodies.
 */
export const PIECES: readonly PieceRecipe[] = [
  {
    // A close crop: the bald scalp of the men's base head, lifted a few millimetres.
    name: 'Hair_BUZZ',
    slot: 'Hair',
    flat: true,
    from: [{ source: 'modular_men/Casual2.glb', materials: ['Skin'] }],
    shape: (p) => shell(p, isCropped, 0.02),
  },
  {
    name: 'Hair_SHORT',
    slot: 'Hair',
    from: [{ source: 'modular_men/Casual.glb', materials: ['Hair'] }],
    sculpt: SCULPT_STYLES.SHORT,
    cap: UNDER_CAP,
  },
  {
    name: 'Hair_MESSY',
    slot: 'Hair',
    from: [{ source: 'modular_men/Beach.glb', materials: ['Hair'] }],
    sculpt: SCULPT_STYLES.MESSY,
    cap: UNDER_CAP,
  },
  {
    name: 'Hair_PONYTAIL',
    slot: 'Hair',
    from: [{ source: 'modular_men/Casual2.glb', materials: ['Hair'] }],
    sculpt: SCULPT_STYLES.PONYTAIL,
    cap: UNDER_CAP,
  },
  {
    name: 'Hair_BUN',
    slot: 'Hair',
    from: [{ source: 'modular_women/Formal.glb', materials: ['Red'] }],
    sculpt: SCULPT_STYLES.BUN,
    cap: UNDER_CAP,
  },
  {
    name: 'Hair_LONG',
    slot: 'Hair',
    from: [{ source: 'modular_women/Soldier.glb', materials: ['Hair_Brown'] }],
    // Long hair falls behind the ears and over the nape: the cap goes down there too.
    sculpt: SCULPT_STYLES.LONG,
    cap: {
      offset: 0.015,
      keep: (v) => (v[1] > BROW && !(v[2] > 0.3 && v[1] < 0.16)) || (v[1] > -0.5 && v[2] < 0.1),
    },
  },
  {
    // A shadow of growth: the men's jaw, lip and chin, lifted a little and half see-through.
    name: 'FacialHair_STUBBLE',
    slot: 'Stubble',
    from: [],
    ownSkin: true,
    shape: (p, mouth) => shell(p, isJaw(mouth), 0.008),
  },
  {
    name: 'FacialHair_MUSTACHE',
    slot: 'FacialHair',
    lip: true,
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

/** The head materials by role, after renaming (both bodies). */
const HEAD_MATERIALS = { skin: ['Skin', 'Skin_Darker'], eye: 'Eye', brow: 'Eyebrows' } as const;

/** A piece from the unit head box back into head-bone space (what the head mount does). */
function fromHeadBox(piece: Piece, box: HeadBox): Piece {
  const positions = new Float32Array(piece.positions.length);
  for (let i = 0; i < positions.length; i++) {
    positions[i] = piece.positions[i]! * box.size[i % 3]! + box.center[i % 3]!;
  }
  return { ...piece, positions };
}

/** A head-space point in the unit head box. */
const toHeadBox = (p: Vec3, box: HeadBox): Vec3 =>
  [0, 1, 2].map((a) => (p[a]! - box.center[a]!) / box.size[a]!) as Vec3;

/** The eyes carry their colour in `eye.png`: their material's own colour must not tint it. */
function whiten(doc: Document, name: string): void {
  const m = doc
    .getRoot()
    .listMaterials()
    .find((x) => x.getName() === name);
  if (!m) throw new Error(`No ${name} material`);
  m.setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(0).setRoughnessFactor(0.1);
}

/** The bald cranium of the men's base head, in unit head-box space: crown, sides and back. */
const SCALP = {
  source: 'modular_men/Casual2.glb',
  above: -0.35,
  front: 0,
  crown: 0.15,
  hairline: 0.1,
};
/** Where the scalp graft replaces the head's own skin: the back of the skull (ears kept). */
const isGraftedBack = (v: Vec3) => v[2] < -0.05 && v[1] > -0.45 && Math.abs(v[0]) < 0.38;

/** How far the body's neck is pushed out before it joins the head's field (unit head box). */
const NECK_INFLATE = 0.012;

/** The top of the body's neck, from just under the head's neck rim up, in unit head-box space. */
function neckCollar(bodyNode: Node, headNode: Node, box: HeadBox): Piece {
  const head = normalizePiece(extractHeadSpace(headNode, ['Skin', 'Skin_Darker']), box);
  let rim = Infinity;
  for (let i = 1; i < head.positions.length; i += 3) rim = Math.min(rim, head.positions[i]!);
  const neck = normalizePiece(extractHeadSpace(bodyNode, ['Skin']), box);
  return shell(neck, (v) => v[1] > rim - 0.12 && Math.hypot(v[0], v[2]) < 0.35, NECK_INFLATE);
}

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
  const cranium = normalizePiece(
    extractHeadSpace(findMeshNode(scalpDoc, '_Head'), ['Skin']),
    boxOf(SCALP.source),
  );
  // Only the back of the cranium: the women's own face and forehead stay in front of it.
  const scalp = shell(
    cranium,
    (v) =>
      v[1] > SCALP.above && (v[2] < SCALP.front || (v[1] > SCALP.crown && v[2] < SCALP.hairline)),
    0,
  );

  // Each piece, built for a body from that body's own face (only `ownSkin` pieces use it).
  const pieces: {
    recipe: PieceRecipe;
    build: (face: Piece, mouth: Mouth) => Piece;
    /** A sculpted style's envelope, then (once the heads are sculpted) its mesh per body. */
    envelope?: Envelope;
    carded?: CardPiece[];
  }[] = [];
  for (const recipe of PIECES) {
    if (recipe.ownSkin) {
      pieces.push({ recipe, build: (face, mouth) => recipe.shape?.(face, mouth) ?? face });
      continue;
    }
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
    let built: Piece;
    if (recipe.cap) {
      // The cap is smoothed on its own and kept whole: reducing it with the strands would open
      // holes to the scalp.
      const cap = await smoothPiece(
        shell(cranium, recipe.cap.keep, recipe.cap.offset),
        CAP_TRIANGLES,
        DEFAULT_REFINE,
        0.15,
      );
      const strands = await smoothPiece(
        piece,
        BASE_TRIANGLES[recipe.slot] - cap.indices.length / 3,
        DEFAULT_REFINE,
        0.1,
      );
      built = mergePieces([cap, strands]);
    } else {
      built = await smoothPiece(piece, BASE_TRIANGLES[recipe.slot]);
    }
    if (recipe.sculpt) {
      // Scalp hair is sculpted as one solid (hair-sculpt.ts) from the style's envelope, once
      // both heads are sculpted: it tucks into their skin at the hairline.
      pieces.push({ recipe, build: () => built, envelope: new Envelope(built) });
      continue;
    }
    pieces.push({ recipe, build: () => built });
    const shellTris = recipe.slot === 'Stubble' || recipe.flat ? 0 : HAIR_OPTIONS.layers;
    log(`${recipe.name}: ${(built.indices.length / 3) * (1 + shellTris)} triangles with shells`);
  }

  const baseHead = loadBaseHead(parseObj(await readFile(BASE_MESH, 'utf8')));
  // Each body's sculpted skin (unit head box), and what is left to do for it once the shared
  // hair is sculpted against both.
  const skins: Piece[] = [];
  const finish: (() => Promise<void>)[] = [];
  for (const body of BODIES) {
    const doc = await read(body.source);
    const box = boxOf(body.source);
    dropPrimitives(findMeshNode(doc, '_Head'), body.hair);
    // Smooth organic forms (issue #151): every skinned mesh, on the same skeleton. The head is
    // re-sculpted below, once its materials have their shared names.
    for (const node of skinnedMeshNodes(doc)) {
      if (node.getName().endsWith('_Head')) continue;
      const name = node.getName();
      const r = name.endsWith('_Body')
        ? await refineSkinnedNode(
            doc,
            node,
            BODY_GROWTH + HAND_EXTRA / sourceTriangles(node),
            DEFAULT_REFINE,
            0.025,
            HANDS,
          )
        : await refineSkinnedNode(doc, node, CLOTHING_GROWTH, DEFAULT_REFINE, CLOTHING_ERROR);
      log(
        `${body.out} ${r.node}: ${r.before} → ${r.after} triangles` +
          (r.detail !== undefined ? ` (hands ${r.detail})` : ''),
      );
    }
    renameMaterials(doc, body.materials);
    // The hm08 face fitted onto this body's head, with real eyes and soft brow cards
    // (head-sculpt.ts). The women's scalp graft gives the fit its crown, so a bald head is whole.
    const headNode = findMeshNode(doc, '_Head');
    const graft = body.scalp ? [fromHeadBox(scalp, box)] : [];
    // The body's own neck, a little inflated, joins the field too: the head's neck then wraps
    // around it, and the body never shows through below the chin.
    graft.push(fromHeadBox(neckCollar(findMeshNode(doc, '_Body'), headNode, box), box));
    const face = hm08Face(baseHead, body.face);
    const sculpt = await sculptHead(
      doc,
      headNode,
      HEAD_MATERIALS,
      face,
      graft,
      DEFAULT_SCULPT,
      (c) => (body.scalp ? isGraftedBack(toHeadBox(c, box)) : false),
    );
    log(
      `${body.out} head: ${sculpt.before} → ${sculpt.skin} skin + ${sculpt.eyes} eyes + ${sculpt.brows} brows`,
    );
    whiten(doc, HEAD_MATERIALS.eye);
    const tucked = tuckUnderHead(
      findMeshNode(doc, '_Body'),
      headNode,
      ['Skin'],
      ['Skin', 'Skin_Darker'],
    );
    log(
      `${body.out} neck: ${tucked.body} body and ${tucked.head} head vertices tucked at the seam`,
    );
    // The sculpted face that `ownSkin` layers (stubble) hug.
    const skinFace = normalizePiece(extractHeadSpace(headNode, ['Skin', 'Skin_Darker']), box);
    const mouth: Mouth = {
      center: toHeadBox(sculpt.mouth.center, box),
      halfWidth: sculpt.mouth.halfWidth / box.size[0],
    };
    renameNodes(doc, body.joints);
    const mount = addHeadMount(doc, box);
    // Distinct base colours (the client re-tints them all): the optimizer merges materials that
    // are identical, and each slot must survive as its own material.
    const slots: Record<PieceRecipe['slot'], Material> = {
      Hair: slotMaterial(doc, 'Hair', [0.07, 0.03, 0.01]),
      FacialHair: slotMaterial(doc, 'FacialHair', [0.06, 0.03, 0.01]),
      Stubble: slotMaterial(doc, 'Stubble', [0.05, 0.03, 0.01], STUBBLE_ALPHA),
    };
    // Shell layers of hair and facial hair (alpha-tested strands, see hair-shells.ts).
    const shellSlots: Partial<Record<PieceRecipe['slot'], Material>> = {
      FacialHair: slotMaterial(doc, 'FacialHairShell', [0.06, 0.03, 0.02]).setAlphaMode('MASK'),
    };
    // Facial hair was cut from the source heads: it moves so the mustache's centre is on the new
    // upper lip (up and forward only), then hugs the new face.
    const lipPiece = pieces.find((p) => p.recipe.lip);
    const shift: Vec3 = [0, 0, 0];
    if (lipPiece) {
      const lip = fromHeadBox(lipPiece.build(skinFace, mouth), box).positions;
      const n = lip.length / 3;
      for (const a of [1, 2]) {
        let sum = 0;
        for (let i = 0; i < n; i++) sum += lip[i * 3 + a]!;
        shift[a] = sculpt.upperLip[a]! - sum / n;
      }
    }
    const conformed = (piece: Piece): Piece => {
      const inHead = fromHeadBox(piece, box);
      const positions = new Float32Array(piece.positions.length);
      for (let i = 0; i < positions.length / 3; i++) {
        const p = inHead.positions.subarray(i * 3, i * 3 + 3);
        const moved: Vec3 = [p[0]!, p[1]! + shift[1], p[2]! + shift[2]];
        positions.set(toHeadBox(sculpt.conform(moved), box), i * 3);
      }
      return { ...piece, positions };
    };
    const bodyIndex = skins.push(skinFace) - 1;
    finish.push(async () => {
      for (const { recipe, build, carded } of pieces) {
        if (carded) {
          addHairPiece(doc, mount, recipe.name, carded[bodyIndex]!, slots.Hair);
          continue;
        }
        const stubble = recipe.slot === 'Stubble';
        const built = build(skinFace, mouth);
        const piece = withHairFlow(
          recipe.slot === 'FacialHair' ? conformed(built) : built,
          stubble ? STUBBLE_REPEAT : HAIR_OPTIONS.repeat,
        );
        const shellMaterial = recipe.flat ? undefined : shellSlots[recipe.slot];
        const shells = shellMaterial && {
          stack: shellStack(piece, HAIR_OPTIONS.layers, HAIR_OPTIONS.thickness),
          material: shellMaterial,
        };
        addTexturedPiece(doc, mount, recipe.name, piece, slots[recipe.slot], shells);
      }
      const out = join(COMPOSED, basename(body.out));
      await mkdir(dirname(out), { recursive: true });
      await io.write(out, doc);
      log(`${body.out}: head box centre ${fmt(box.center)}, size ${fmt(box.size)}`);
    });
  }
  // Sculpted hair fits each body's own head: it tucks into that skin at the hairline.
  const skulls = skins.map((skin) => new Skull([skin]));
  for (const p of pieces) {
    if (!p.envelope || !p.recipe.sculpt) continue;
    p.carded = [];
    for (const skull of skulls) {
      p.carded.push(await sculptHair(p.envelope, skull, p.recipe.sculpt, HAIR_TRIANGLES));
    }
    log(
      `${p.recipe.name}: ${p.carded.map((c) => c.indices.length / 3).join(' / ')} sculpted triangles`,
    );
  }
  for (const f of finish) await f();
  await proportionPlayers(log);
}

const fmt = (v: Vec3) => v.map((x) => x.toFixed(3)).join(' ');

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await composePlayers();
}
