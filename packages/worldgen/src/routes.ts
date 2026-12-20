import { len2 } from './det-math';
import { RING1_ROUTE_FRACTION } from './features';
import type { TerrainQueries } from './queries';
import { FEATURE_TYPES, type FeatureType, type ZoneLayout } from './types';

/** Feature coverage and rings on a square grid, for route analysis. */
export interface CoverageGrid {
  /** Cells per side. */
  size: number;
  cellSize: number;
  /** Per cell: bit mask of covering feature types (bit i = `FEATURE_TYPES[i]`). */
  mask: Uint8Array;
  /** Per cell: 1-based ring, or 0 outside the playable radius. */
  ring: Uint8Array;
  /** Per cell: distance from camp. */
  radius: Float32Array;
}

/** Rasterize which feature types cover each cell (cell centres). */
export function coverageGrid(queries: TerrainQueries, cellSize = 4): CoverageGrid {
  const world = queries.world;
  const size = 2 * Math.ceil(world.radius / cellSize) + 1;
  const half = (size - 1) / 2;
  const mask = new Uint8Array(size * size);
  const ring = new Uint8Array(size * size);
  const radius = new Float32Array(size * size);
  for (let row = 0; row < size; row++) {
    const z = (row - half) * cellSize;
    for (let col = 0; col < size; col++) {
      const x = (col - half) * cellSize;
      const i = row * size + col;
      const r = len2(x, z);
      radius[i] = r;
      if (r > world.radius) continue;
      ring[i] = queries.ringAt(x, z);
      mask[i] = queries.coverageMask(x, z);
    }
  }
  return { size, cellSize, mask, ring, radius };
}

/** Whether a cell counts as "in" ring `ring` for route checks. */
function reached(
  grid: CoverageGrid,
  i: number,
  ring: number,
  zones: readonly ZoneLayout[],
): boolean {
  if (ring === 1) {
    // The camp is inside ring 1, so reaching ring 1 means reaching its outer part.
    const outer = (zones[0] as ZoneLayout).outerRadius;
    return (grid.radius[i] as number) >= outer * RING1_ROUTE_FRACTION;
  }
  return (grid.ring[i] as number) >= ring;
}

/** Can a walker get from camp to the ring touching only cells whose features are in `allowed`? */
function routeExists(
  grid: CoverageGrid,
  ring: number,
  zones: readonly ZoneLayout[],
  allowed: number,
): boolean {
  const { size, mask } = grid;
  const seen = new Uint8Array(size * size);
  const start = ((size - 1) / 2) * size + (size - 1) / 2;
  const queue = new Int32Array(size * size);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  seen[start] = 1;
  while (head < tail) {
    const i = queue[head++] as number;
    if (reached(grid, i, ring, zones)) return true;
    const row = Math.floor(i / size);
    const col = i - row * size;
    // 8-connected: diagonal steps are allowed, as a walker could take them.
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const r = row + dr;
        const c = col + dc;
        if ((dr === 0 && dc === 0) || r < 0 || c < 0 || r >= size || c >= size) continue;
        const j = r * size + c;
        if (seen[j] || grid.ring[j] === 0 || ((mask[j] as number) & ~allowed) !== 0) continue;
        seen[j] = 1;
        queue[tail++] = j;
      }
    }
  }
  return false;
}

export interface RouteVariety {
  /** The fewest distinct feature types any route from camp to the ring must cross (capped at 2). */
  fewestTypes: 0 | 1 | 2;
  /** When `fewestTypes` is 1, a type that alone lets a walker through. */
  via?: FeatureType;
}

/**
 * The fewest distinct terrain feature types any route from the camp to `ring` must cross
 * (bible: "a mix of feature types along any route out of camp"). Exact on the coverage grid:
 * it floods out from the camp through cells covered by no feature, then by each single type.
 */
export function routeVariety(
  grid: CoverageGrid,
  ring: number,
  zones: readonly ZoneLayout[],
): RouteVariety {
  if (routeExists(grid, ring, zones, 0)) return { fewestTypes: 0 };
  for (let i = 0; i < FEATURE_TYPES.length; i++) {
    if (routeExists(grid, ring, zones, 1 << i)) {
      return { fewestTypes: 1, via: FEATURE_TYPES[i] as FeatureType };
    }
  }
  return { fewestTypes: 2 };
}
