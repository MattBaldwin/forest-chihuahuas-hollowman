import { RepeatWrapping, type Texture } from 'three';
import type { AssetManager } from '../../assets/asset-manager';

/** A scanned tiling surface: albedo and tangent-space normal. */
export interface ForestSurface {
  map: Texture;
  normalMap: Texture;
}

/** The forest's baked foliage atlases and scanned surfaces (`scripts/forest-cards/`, ASSETS.md). */
export interface ForestMaps {
  canopy: Texture;
  needles: Texture;
  undergrowth: Texture;
  bark: ForestSurface;
  /** Living floor, late-summer leaf litter, and the grey floor of the dead rings. */
  moss: ForestSurface;
  litter: ForestSurface;
  ash: ForestSurface;
}

const T = 'textures/forest-';
const N = 'textures/props/forest-';
const ATLASES = [`${T}canopy`, `${T}needles`, `${T}undergrowth`] as const;
const SURFACES = [
  [`${T}bark`, `${N}bark-nor`],
  [`${T}floor-moss`, `${N}floor-moss-nor`],
  [`${T}floor-litter`, `${N}floor-litter-nor`],
  [`${T}floor-ash`, `${N}floor-ash-nor`],
] as const;

export const FOREST_TEXTURE_ASSETS: readonly string[] = [...ATLASES, ...SURFACES.flat()];

/** Load (or share) the forest's textures. Pair with `releaseForestMaps`. */
export async function acquireForestMaps(assets: AssetManager): Promise<ForestMaps> {
  const [atlases, surfaces] = await Promise.all([
    Promise.all(ATLASES.map((ref) => assets.acquire<Texture>(ref))),
    Promise.all(
      SURFACES.map(async ([color, normal]): Promise<ForestSurface> => {
        const [map, normalMap] = await Promise.all([
          assets.acquire<Texture>(color),
          assets.acquire<Texture>(normal),
        ]);
        for (const t of [map, normalMap]) {
          t.wrapS = t.wrapT = RepeatWrapping;
          t.anisotropy = 4;
          t.needsUpdate = true;
        }
        return { map, normalMap };
      }),
    ),
  ]);
  for (const t of atlases) {
    t.anisotropy = 2;
    t.needsUpdate = true;
  }
  const [canopy, needles, undergrowth] = atlases as [Texture, Texture, Texture];
  const [bark, moss, litter, ash] = surfaces as [
    ForestSurface,
    ForestSurface,
    ForestSurface,
    ForestSurface,
  ];
  return { canopy, needles, undergrowth, bark, moss, litter, ash };
}

export function releaseForestMaps(assets: AssetManager): void {
  for (const ref of FOREST_TEXTURE_ASSETS) assets.release(ref);
}
