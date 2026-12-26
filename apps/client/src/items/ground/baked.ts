/**
 * The baked ground models' format (#352), shared by the bake (`scripts/ground-models/`) and the
 * game (`scenes/gathering/world-item-models.ts`).
 *
 * One `.glb` per item model at `public/assets/items/models/ground/<name>.glb` (ref
 * `models/ground/<name>`): one node per part, each holding its merged, ground-ready geometry
 * (`ground-model.ts`), Meshopt-compressed and quantised. What the geometry can't carry is in
 * glTF `extras` (three puts them in `userData`):
 * - the scene's: `GroundModelExtras`;
 * - each part node's: `GroundPartExtras`, the material to put back together.
 *
 * Textures are not copied in: a part names where its maps come from (`GroundTextureSource`),
 * the shared surface maps and scans of the `items` bundle, which the icons load anyway. Only
 * textures painted in code are baked into the file, as KTX2.
 */

/** Bumped when this format changes: the game refuses a file of another version. */
export const GROUND_BAKE_VERSION = 1;

/** Where a part's texture comes from. */
export type GroundTextureSource =
  /** A standalone texture asset (an `item-<surface>-{diff,nor}` map). */
  | { ref: string }
  /** Texture `texture` (its glTF index) inside scan `scan` (a `models/items/<name>` asset). */
  | { scan: string; texture: number }
  /** Painted in code (#194) and baked into this file: its glTF texture index here. */
  | { painted: number };

/** A texture as the part uses it: its source, and how it is laid on the UVs. */
export interface GroundTexture {
  source: GroundTextureSource;
  repeat: [number, number];
  offset: [number, number];
  rotation: number;
  center: [number, number];
  /** sRGB colour data (a colour map), else linear data. */
  srgb: boolean;
}

/** Extras on a part's node: its material, which is the sack's kind (`ground-model.ts`). */
export interface GroundPartExtras {
  name: string;
  /** Null: the blank white map. */
  map: GroundTexture | null;
  /** Null: the blank flat normal map. */
  normalMap: GroundTexture | null;
  normalScale: [number, number];
  roughness: number;
  metalness: number;
  /** Linear RGB. */
  emissive: [number, number, number];
  /**
   * The part's UVs are stored in [0, 1] (so they quantise): the real UV is `min + size × stored`.
   * The game folds this into each texture's offset and repeat (`onStoredUvs`).
   */
  uv: { min: [number, number]; size: [number, number] };
}

/**
 * Offset and repeat that lay a texture on stored UVs as `t` lay on the real ones (see
 * `GroundPartExtras.uv`). Exact while the texture isn't rotated, which the bake checks.
 */
export function onStoredUvs(
  t: Pick<GroundTexture, 'repeat' | 'offset' | 'center'>,
  uv: GroundPartExtras['uv'],
): { repeat: [number, number]; offset: [number, number] } {
  const axis = (i: 0 | 1) => ({
    repeat: t.repeat[i] * uv.size[i],
    offset: t.offset[i] + t.repeat[i] * (uv.min[i] - t.center[i] + uv.size[i] * t.center[i]),
  });
  const u = axis(0);
  const v = axis(1);
  return { repeat: [u.repeat, v.repeat], offset: [u.offset, v.offset] };
}

/** Extras on the scene. */
export interface GroundModelExtras {
  version: number;
  /** The item model's `asset` ref. */
  asset: string;
  /** The template's uniform scale (`dropScale`). */
  scale: number;
}

/** The baked file's ref for an item model's `asset` ref (`models/items/rock` → `models/ground/rock`). */
export function groundRef(asset: string): string {
  return `models/ground/${asset.split('/').pop() as string}`;
}
