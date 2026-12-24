import type { TerrainQueries } from '@fch/worldgen';

let current: TerrainQueries | null = null;

/**
 * The terrain the game scene is showing (null outside a game). Read-only consumers such as the
 * spatial audio (#242: water emitters, wading footsteps) ask it where the water is without the
 * scene having to hand it around, like `activeCamera()`.
 */
export function activeTerrain(): TerrainQueries | null {
  return current;
}

export function setActiveTerrain(terrain: TerrainQueries | null): void {
  current = terrain;
}

/** Water deeper than this at an entity's position wets its feet (metres). */
export const FEET_IN_WATER_DEPTH = 0.04;
