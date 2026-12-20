import { RepeatWrapping, type Texture } from 'three';
import type { AssetManager } from '../../assets/asset-manager';

/** A tiling PBR surface: albedo, tangent-space normal and roughness (green channel). */
export interface PbrMaps {
  map: Texture;
  normalMap: Texture;
  roughnessMap?: Texture;
}

/** The campfire's surfaces: bark for the logs, rock for the ring stones. */
export interface CampfireMaps {
  bark: PbrMaps;
  rock: PbrMaps;
}

/**
 * The scanned CC0 texture sets the campfire uses (Poly Haven, listed in ASSETS.md), as asset refs.
 * Without them (unit tests) `CampfireView` falls back to the forest's procedural maps.
 */
export const CAMPFIRE_TEXTURES = {
  bark: {
    map: 'textures/props/pine-bark-diff',
    normalMap: 'textures/props/pine-bark-nor',
    roughnessMap: 'textures/props/pine-bark-rough',
  },
  rock: {
    map: 'textures/props/rock-boulder-diff',
    normalMap: 'textures/props/rock-boulder-nor',
    roughnessMap: 'textures/props/rock-boulder-rough',
  },
} as const;

export const CAMPFIRE_TEXTURE_ASSETS: readonly string[] = Object.values(CAMPFIRE_TEXTURES).flatMap(
  (set) => Object.values(set),
);

async function acquireSet(
  assets: AssetManager,
  refs: (typeof CAMPFIRE_TEXTURES)[keyof typeof CAMPFIRE_TEXTURES],
): Promise<PbrMaps> {
  const [map, normalMap, roughnessMap] = await Promise.all([
    assets.acquire<Texture>(refs.map),
    assets.acquire<Texture>(refs.normalMap),
    assets.acquire<Texture>(refs.roughnessMap),
  ]);
  for (const t of [map, normalMap, roughnessMap]) {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }
  return { map, normalMap, roughnessMap };
}

/** Load (or share) the campfire's texture sets. Pair with `releaseCampfireMaps`. */
export async function acquireCampfireMaps(assets: AssetManager): Promise<CampfireMaps> {
  const [bark, rock] = await Promise.all([
    acquireSet(assets, CAMPFIRE_TEXTURES.bark),
    acquireSet(assets, CAMPFIRE_TEXTURES.rock),
  ]);
  return { bark, rock };
}

export function releaseCampfireMaps(assets: AssetManager): void {
  for (const ref of CAMPFIRE_TEXTURE_ASSETS) assets.release(ref);
}
