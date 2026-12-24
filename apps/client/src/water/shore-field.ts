/**
 * Where the water's edge runs, at sub-cell precision (#242). The terrain grid is 4 m, while a
 * stream's footprint is a few metres wide and bounded by straight segments: a water sheet that
 * stops on grid cells reads as a slab with square ends. This samples, at every grid vertex near
 * water, the signed distance to the nearest STREAM or BOG footprint edge (positive inside) and
 * the water level there. Interpolated across a triangle, a signed distance to a straight edge is
 * exact, so the water shader can cut the sheet along the real footprint (with noise, so the line
 * is irregular), and the bank can darken in a wet margin outside it.
 *
 * Mirrors the feature index's geometry: per feature, the nearest point on its centre line, with
 * half-width and level interpolated along that segment (so open ends are round caps, and single-
 * point bogs are discs). Pure and deterministic.
 */
import type { TerrainFeature, WorldData } from '@fch/worldgen';

/** How far outside a footprint the field is sampled (metres); beyond it the value is -REACH. */
export const SHORE_REACH = 6;
/**
 * How far (metres, either way) the water shader's noise moves the edge off the footprint line,
 * so it is irregular. Cells the edge can reach this way get water triangles.
 */
export const SHORE_NOISE = 1.2;
/**
 * Metres of shore per metre of depth where the bank rises out of the water inside a footprint:
 * a gently sloping bank, so 0.25 m of water reads as 1 m from the edge.
 */
export const DEPTH_TO_SHORE = 4;

export interface ShoreField {
  /** Signed distance to the nearest water footprint edge per grid vertex, metres (+ inside). */
  dist: Float32Array;
  /** The water level of the feature that sets `dist` (NaN where no water is within reach). */
  level: Float32Array;
}

function isWater(f: TerrainFeature): boolean {
  return f.type === 'STREAM' || f.type === 'BOG';
}

/** The shore field over `world`'s heightmap grid, `(rows + 1) × (cols + 1)` vertices. */
export function shoreField(world: WorldData): ShoreField {
  const hm = world.heightmap;
  const w = hm.cols + 1;
  const n = (hm.rows + 1) * w;
  const half = hm.cols / 2;
  const cs = hm.cellSize;
  const dist = new Float32Array(n).fill(-SHORE_REACH);
  const level = new Float32Array(n).fill(Number.NaN);
  // Per feature: the nearest centre-line distance to each vertex in reach, as the index does.
  const best = new Float32Array(n);
  const bestHalf = new Float32Array(n);
  const bestLevel = new Float32Array(n);
  const stamp = new Int32Array(n).fill(-1);
  const touched: number[] = [];
  world.features.forEach((f, fi) => {
    if (!isWater(f)) return;
    const pts = f.points;
    const segs = pts.length === 1 ? 1 : f.closed ? pts.length : pts.length - 1;
    touched.length = 0;
    for (let s = 0; s < segs; s++) {
      const a = pts[s]!;
      const b = pts.length === 1 ? a : pts[(s + 1) % pts.length]!;
      const reach = Math.max(a.halfWidth, b.halfWidth) + SHORE_REACH;
      const c0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach) / cs + half));
      const c1 = Math.min(hm.cols, Math.ceil((Math.max(a.x, b.x) + reach) / cs + half));
      const r0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - reach) / cs + half));
      const r1 = Math.min(hm.rows, Math.ceil((Math.max(a.z, b.z) + reach) / cs + half));
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const len2 = ex * ex + ez * ez;
      for (let r = r0; r <= r1; r++) {
        const z = (r - half) * cs;
        for (let c = c0; c <= c1; c++) {
          const x = (c - half) * cs;
          let t = len2 > 0 ? ((x - a.x) * ex + (z - a.z) * ez) / len2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const d = Math.hypot(a.x + ex * t - x, a.z + ez * t - z);
          const i = r * w + c;
          if (stamp[i] !== fi) {
            stamp[i] = fi;
            best[i] = Infinity;
            touched.push(i);
          }
          if (d < best[i]!) {
            best[i] = d;
            bestHalf[i] = a.halfWidth + (b.halfWidth - a.halfWidth) * t;
            bestLevel[i] = a.level + (b.level - a.level) * t;
          }
        }
      }
    }
    // The union of the water footprints: the largest signed distance wins.
    for (const i of touched) {
      const sd = bestHalf[i]! - best[i]!;
      if (sd > dist[i]!) {
        dist[i] = Math.max(sd, -SHORE_REACH);
        level[i] = bestLevel[i]!;
      }
    }
  });
  return { dist, level };
}
