/**
 * Texture budgets per asset (#161). A prop is a small object on screen, so its maps are sized to
 * that: at most 512² each, and at most four 512² maps' worth of texels in all (about 1.3 MB of
 * GPU memory with mipmaps at 1 byte per texel, as ETC1S/UASTC transcode to). Characters and
 * standalone textures keep the pipeline's 1024² edge (art-direction asset budgets), except the
 * tiling textures of props (`textures/props/`), which take the prop's 512² edge.
 *
 * `pnpm assets:optimize` fits every texture to its asset's edge, and `pnpm assets:check` fails
 * on any shipped asset over its budget.
 */

export interface TextureBudget {
  /** Largest texture edge, in pixels. */
  maxEdge: number;
  /** Sum of width × height over the asset's textures (base level). */
  maxTexels: number;
  /** What the budget is for, in the check's messages. */
  label: string;
}

const PROP: TextureBudget = { maxEdge: 512, maxTexels: 4 * 512 * 512, label: 'prop' };
const CHARACTER: TextureBudget = {
  maxEdge: 1024,
  maxTexels: 4 * 1024 * 1024,
  label: 'character',
};
const TEXTURE: TextureBudget = { maxEdge: 1024, maxTexels: 1024 * 1024, label: 'texture' };
/** A tiling texture for a prop (under `textures/props/`): a prop's 512² edge, one map per file. */
const PROP_TEXTURE: TextureBudget = { maxEdge: 512, maxTexels: 512 * 512, label: 'prop texture' };

/**
 * The budget for an asset by its path under `assets/` (e.g. `core/models/lantern.glb`): player
 * and creature models are characters, every other model is a prop.
 */
export function textureBudget(path: string): TextureBudget {
  const p = path.replace(/\\/g, '/');
  if (/\.(ktx2|png|jpe?g)$/i.test(p))
    return /(^|\/)textures\/props\//i.test(p) ? PROP_TEXTURE : TEXTURE;
  if (/(^|\/)(player|creature|chihuahua|hollowman)[-_/]/i.test(p)) return CHARACTER;
  return PROP;
}

/** Width and height of a KTX2 file, from its header. */
export function ktx2Size(bytes: Uint8Array): { width: number; height: number } {
  const id = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 28 || id.some((b, i) => bytes[i] !== b)) throw new Error('not a KTX2 file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(20, true), height: view.getUint32(24, true) };
}

/** The images in a GLB and its extensions used, from its JSON chunk and binary chunk. */
export function glbImages(glb: Uint8Array): {
  extensionsUsed: string[];
  images: { mimeType: string; bytes: Uint8Array }[];
} {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB file');
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength))) as {
    extensionsUsed?: string[];
    images?: { mimeType?: string; bufferView?: number }[];
    bufferViews?: { byteOffset?: number; byteLength: number }[];
  };
  const binStart = 20 + jsonLength + 8;
  const images = (json.images ?? []).flatMap((image) => {
    const bv = image.bufferView === undefined ? undefined : json.bufferViews?.[image.bufferView];
    if (!bv) return [];
    const start = binStart + (bv.byteOffset ?? 0);
    return [{ mimeType: image.mimeType ?? '', bytes: glb.subarray(start, start + bv.byteLength) }];
  });
  return { extensionsUsed: json.extensionsUsed ?? [], images };
}

/** Problems with one shipped asset against its texture budget (and the no-Draco rule). */
export function checkAssetTextures(path: string, bytes: Uint8Array): string[] {
  const budget = textureBudget(path);
  const sizes: { width: number; height: number }[] = [];
  const problems: string[] = [];
  if (/\.glb$/i.test(path)) {
    const { extensionsUsed, images } = glbImages(bytes);
    if (extensionsUsed.includes('KHR_draco_mesh_compression'))
      problems.push(`${path}: uses Draco; the client ships no Draco decoder (use Meshopt)`);
    for (const image of images) {
      if (image.mimeType !== 'image/ktx2') {
        problems.push(`${path}: has a ${image.mimeType || 'non-KTX2'} texture (expected KTX2)`);
        continue;
      }
      sizes.push(ktx2Size(image.bytes));
    }
  } else if (/\.ktx2$/i.test(path)) {
    sizes.push(ktx2Size(bytes));
  } else {
    return [];
  }
  for (const { width, height } of sizes) {
    if (Math.max(width, height) > budget.maxEdge)
      problems.push(
        `${path}: ${width}×${height} texture is over the ${budget.label} budget of ${budget.maxEdge}²`,
      );
  }
  const texels = sizes.reduce((sum, s) => sum + s.width * s.height, 0);
  if (texels > budget.maxTexels)
    problems.push(
      `${path}: ${texels.toLocaleString('en')} texels of textures, over the ${budget.label} budget of ${budget.maxTexels.toLocaleString('en')}`,
    );
  return problems;
}
