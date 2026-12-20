/**
 * pnpm assets:item-sources — the source files for item models (#194).
 *
 * Inventory icons are rendered from one 3D model per item (`apps/client/src/items/`). Where a
 * Poly Haven photoscan fits, the item's model starts from it. This step turns the fetched scans
 * (`pnpm assets:fetch`, under `assets-src/.sources/polyhaven/`) into the files the optimizer
 * ships in the `items` bundle:
 *
 * - **Models:** the one mesh the item uses is cut out of its scan (some scans are sets), centred
 *   on the origin and scaled to the item's real size in metres. Its textures are kept, unless
 *   the item's model re-materials it in the client (`keepTextures: false`), so no unused map is
 *   shipped. Output: `assets-src/items/models/items/<name>.glb` (asset ref
 *   `models/items/<name>`, the item's `asset` in content).
 * - **Textures:** tiling PBR scans for the procedural parts of item models, copied as
 *   `assets-src/items/textures/props/item-<name>-{diff,nor,rough}.jpg`. A `desaturate` texture
 *   becomes a light grey PNG, so the model's material colour sets the hue. Every map is a 1024²
 *   square (KTX2 block compression needs power-of-two edges; some scans are a few pixels short).
 *
 * Then run `pnpm assets:optimize --only items/` (Meshopt, KTX2, the 512² prop budget).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getBounds, prune } from '@gltf-transform/functions';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { createIO, type DecodedImage } from './optimize';

export interface ItemModelSource {
  /** Output name: `models/items/<name>`. */
  name: string;
  /** Poly Haven asset id, fetched to `.sources/polyhaven/models/<id>/<id>.gltf`. */
  scan: string;
  /** The mesh to keep (its node name in the scan). */
  node: string;
  /** Longest edge of the result, in metres (the item's real size). */
  size: number;
  /** Keep the scan's own textures (false: the client gives the mesh its own material). */
  keepTextures: boolean;
}

export interface ItemTextureSource {
  /** Output name: `textures/props/item-<name>-{diff,nor,rough}`. */
  name: string;
  /** Poly Haven texture id, fetched to `.sources/polyhaven/<id>_{diff,nor_gl,rough}_1k.jpg`. */
  scan: string;
  /** Write the colour map as grey, for a material that tints it. */
  desaturate?: boolean;
}

/** Agent's choice (#194): which scan each scanned item starts from, and its size. */
export const ITEM_MODEL_SOURCES: readonly ItemModelSource[] = [
  {
    name: 'rock',
    scan: 'rock_moss_set_02',
    node: 'rock_moss_set_02_rock08',
    size: 0.15,
    keepTextures: true,
  },
  {
    name: 'stone',
    scan: 'rock_moss_set_02',
    node: 'rock_moss_set_02_rock07',
    size: 0.12,
    keepTextures: true,
  },
  {
    name: 'stick',
    scan: 'dry_branches_medium_01',
    node: 'dry_branches_medium_01_c',
    size: 0.7,
    keepTextures: true,
  },
  {
    name: 'work-gloves',
    scan: 'garden_gloves_01',
    node: 'garden_gloves_01',
    size: 0.3,
    keepTextures: false,
  },
  {
    name: 'hiking-boots',
    scan: 'rubber_boots',
    node: 'rubber_boots_l',
    size: 0.37,
    keepTextures: false,
  },
  {
    name: 'splitting-maul',
    scan: 'wooden_axe_02',
    node: 'wooden_axe_02',
    size: 0.82,
    keepTextures: true,
  },
  { name: 'scrap-metal', scan: 'can_rusted', node: 'can_rusted', size: 0.15, keepTextures: true },
];

/** Agent's choice (#194): tiling scans for the procedural item models. */
export const ITEM_TEXTURE_SOURCES: readonly ItemTextureSource[] = [
  { name: 'leather', scan: 'fabric_leather_02' },
  { name: 'split-wood', scan: 'rough_wood' },
  { name: 'bark', scan: 'bark_brown_02' },
  { name: 'rust', scan: 'rust_coarse_01' },
  { name: 'canvas', scan: 'denim_fabric_04', desaturate: true },
  { name: 'bone', scan: 'white_plaster_rough_01', desaturate: true },
];

const root = fileURLToPath(new URL('../../../assets-src/', import.meta.url));
const POLYHAVEN = join(root, '.sources/polyhaven');
const OUT = join(root, 'items');

/** Mean of a grey map after levelling (sRGB 0..255): light, so a tint sets the colour. */
export const DESATURATED_MEAN = 190;

/** Edge of every prepared texture: a power-of-two square, which KTX2 block compression needs. */
export const TEXTURE_EDGE = 1024;

/** Bilinear resample of an RGBA image to `edge` × `edge` (tiling scans are nearly square). */
export function resampleSquare(img: DecodedImage, edge: number): DecodedImage {
  if (img.width === edge && img.height === edge) return img;
  const out = new Uint8Array(edge * edge * 4);
  for (let y = 0; y < edge; y++) {
    const sy = Math.min(img.height - 1, ((y + 0.5) * img.height) / edge - 0.5);
    const y0 = Math.max(0, Math.floor(sy));
    const y1 = Math.min(img.height - 1, y0 + 1);
    const fy = Math.max(0, sy - y0);
    for (let x = 0; x < edge; x++) {
      const sx = Math.min(img.width - 1, ((x + 0.5) * img.width) / edge - 0.5);
      const x0 = Math.max(0, Math.floor(sx));
      const x1 = Math.min(img.width - 1, x0 + 1);
      const fx = Math.max(0, sx - x0);
      for (let c = 0; c < 4; c++) {
        const at = (xx: number, yy: number) => img.data[(yy * img.width + xx) * 4 + c] as number;
        const top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * fx;
        const bottom = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * fx;
        out[(y * edge + x) * 4 + c] = Math.round(top + (bottom - top) * fy);
      }
    }
  }
  return { data: out, width: edge, height: edge };
}

/**
 * Grey (Rec. 709 luma, in the image's own sRGB values), levelled so its mean is
 * `DESATURATED_MEAN`: a dark scan (blue denim) then tints as brightly as a pale one.
 */
export function desaturate(img: DecodedImage): DecodedImage {
  const luma = new Float32Array(img.width * img.height);
  let sum = 0;
  for (let p = 0; p < luma.length; p++) {
    const i = p * 4;
    const y =
      0.2126 * (img.data[i] as number) +
      0.7152 * (img.data[i + 1] as number) +
      0.0722 * (img.data[i + 2] as number);
    luma[p] = y;
    sum += y;
  }
  const gain = DESATURATED_MEAN / (sum / luma.length);
  const data = new Uint8Array(img.data.length);
  for (let p = 0; p < luma.length; p++) {
    const y = Math.min(255, Math.round((luma[p] as number) * gain));
    data.set([y, y, y, 255], p * 4);
  }
  return { data, width: img.width, height: img.height };
}

function encodePng(img: DecodedImage): Uint8Array {
  const png = new PNG({ width: img.width, height: img.height });
  png.data.set(img.data);
  return PNG.sync.write(png);
}

async function buildModel(source: ItemModelSource): Promise<string> {
  const io = await createIO();
  const doc = await io.read(join(POLYHAVEN, 'models', source.scan, `${source.scan}.gltf`));
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error(`${source.scan}: no scene`);
  const keep = doc
    .getRoot()
    .listNodes()
    .find((n) => n.getName() === source.node);
  if (!keep?.getMesh()) throw new Error(`${source.scan}: no mesh node "${source.node}"`);
  for (const node of doc.getRoot().listNodes()) if (node !== keep) node.dispose();
  scene.addChild(keep);
  if (!source.keepTextures) {
    for (const material of doc.getRoot().listMaterials()) {
      material.setBaseColorTexture(null);
      material.setNormalTexture(null);
      material.setMetallicRoughnessTexture(null);
      material.setOcclusionTexture(null);
    }
  }
  // Keep the UVs even where the textures are dropped: the client maps its own materials on them.
  await doc.transform(prune({ keepAttributes: true }));
  // Centre on the origin and scale to the item's real size. The node keeps its rotation, so the
  // scan's own "up" stays up.
  const { min, max } = getBounds(scene);
  const longest = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const k = source.size / longest;
  const t = keep.getTranslation();
  const s = keep.getScale();
  keep.setScale([s[0] * k, s[1] * k, s[2] * k]);
  keep.setTranslation([
    (t[0] - (min[0] + max[0]) / 2) * k,
    (t[1] - (min[1] + max[1]) / 2) * k,
    (t[2] - (min[2] + max[2]) / 2) * k,
  ]);
  const out = join(OUT, 'models/items', `${source.name}.glb`);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, await io.writeBinary(doc));
  return out;
}

async function buildTexture(source: ItemTextureSource): Promise<string[]> {
  const outs: string[] = [];
  for (const [map, suffix] of [
    ['diff', 'diff'],
    ['nor_gl', 'nor'],
    ['rough', 'rough'],
  ] as const) {
    const input = new Uint8Array(await readFile(join(POLYHAVEN, `${source.scan}_${map}_1k.jpg`)));
    const decoded = jpeg.decode(input, { useTArray: true, formatAsRGBA: true });
    const square = decoded.width === TEXTURE_EDGE && decoded.height === TEXTURE_EDGE;
    const grey = source.desaturate === true && map === 'diff';
    // A scan that is already a 1024² colour map ships as its own JPEG; anything resampled or
    // levelled is written losslessly.
    const raw = square && !grey;
    const out = join(OUT, 'textures/props', `item-${source.name}-${suffix}.${raw ? 'jpg' : 'png'}`);
    await mkdir(dirname(out), { recursive: true });
    if (raw) await writeFile(out, input);
    else {
      const img = resampleSquare(
        { data: decoded.data, width: decoded.width, height: decoded.height },
        TEXTURE_EDGE,
      );
      await writeFile(out, encodePng(grey ? desaturate(img) : img));
    }
    outs.push(out);
  }
  return outs;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const source of ITEM_MODEL_SOURCES) console.log(`model    ${await buildModel(source)}`);
  for (const source of ITEM_TEXTURE_SOURCES)
    for (const out of await buildTexture(source)) console.log(`texture  ${out}`);
  console.log('Now run: pnpm assets:optimize --only items/');
}
