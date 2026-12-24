import type { BaseTerrain } from './base-terrain';
import { smooth } from './det-math';
import type { FeatureHit, FeatureIndex } from './feature-index';
import type { Heightmap } from './types';

/** Stream banks rise at this gradient away from the channel. */
const BANK_SLOPE = 0.6;

/** Ground height at (x, z): the base terrain shaped by every feature there. */
export function shapedHeight(base: BaseTerrain, index: FeatureIndex, x: number, z: number): number {
  let h = base.height(x, z);
  let raise = 0;
  let carve = 0;
  let bogTarget = 0;
  let bogWeight = 0;
  let waterTarget = Infinity;
  index.forEachHit(x, z, (hit: FeatureHit) => {
    const { d, halfWidth, core, magnitude } = hit;
    switch (hit.feature.type) {
      case 'RIDGE': {
        // A rounded crest with flanks easing out to the edge.
        const t = d <= core ? 0 : (d - core) / (halfWidth - core);
        const s = 1 - t * t;
        raise = Math.max(raise, magnitude * s * s);
        break;
      }
      case 'OUTCROP': {
        // A rocky mound: steep sides, a broken plateau.
        raise = Math.max(raise, magnitude * smooth(halfWidth, core, d));
        break;
      }
      case 'GULLY': {
        // Flat floor, steep walls, easing into the surrounding ground.
        carve = Math.max(carve, magnitude * smooth(halfWidth, core, d));
        break;
      }
      case 'BOG': {
        const w = smooth(halfWidth, core, d);
        if (w > bogWeight) {
          bogWeight = w;
          bogTarget = hit.level - magnitude;
        }
        break;
      }
      case 'STREAM': {
        const target =
          d <= core
            ? hit.level - magnitude * (1 - (d / core) * (d / core))
            : hit.level + (d - core) * BANK_SLOPE;
        if (target < waterTarget) waterTarget = target;
        break;
      }
      case 'DEADFALL':
        break;
    }
  });
  h += raise - carve;
  if (bogWeight > 0) h += (bogTarget - h) * bogWeight;
  if (waterTarget < h) h = waterTarget;
  return h;
}

/** Sample the shaped terrain on a square grid of `cellSize` cells covering ±`extent`. */
export function buildHeightmap(
  base: BaseTerrain,
  index: FeatureIndex,
  extent: number,
  cellSize: number,
): Heightmap {
  const cols = 2 * Math.ceil(extent / cellSize);
  const rows = cols;
  const heights = new Float32Array((rows + 1) * (cols + 1));
  const half = cols / 2;
  for (let row = 0; row <= rows; row++) {
    const z = (row - half) * cellSize;
    for (let col = 0; col <= cols; col++) {
      heights[row * (cols + 1) + col] = shapedHeight(base, index, (col - half) * cellSize, z);
    }
  }
  return { rows, cols, heights, cellSize, centerX: 0, centerZ: 0 };
}

/** Bilinear height from a heightmap (outside it, the nearest edge). */
export function sampleHeightmap(hm: Heightmap, x: number, z: number): number {
  const fx = (x - hm.centerX) / hm.cellSize + hm.cols / 2;
  const fz = (z - hm.centerZ) / hm.cellSize + hm.rows / 2;
  const cx = fx < 0 ? 0 : fx > hm.cols ? hm.cols : fx;
  const cz = fz < 0 ? 0 : fz > hm.rows ? hm.rows : fz;
  let c0 = Math.floor(cx);
  let r0 = Math.floor(cz);
  if (c0 >= hm.cols) c0 = hm.cols - 1;
  if (r0 >= hm.rows) r0 = hm.rows - 1;
  const tx = cx - c0;
  const tz = cz - r0;
  const w = hm.cols + 1;
  const h = hm.heights;
  const h00 = h[r0 * w + c0] as number;
  const h10 = h[r0 * w + c0 + 1] as number;
  const h01 = h[(r0 + 1) * w + c0] as number;
  const h11 = h[(r0 + 1) * w + c0 + 1] as number;
  const a = h00 + (h10 - h00) * tx;
  const b = h01 + (h11 - h01) * tx;
  return a + (b - a) * tz;
}

/**
 * The ground height as the drawn terrain mesh has it: each cell split into the triangles
 * (r,c)–(r+1,c)–(r,c+1) and (r,c+1)–(r+1,c)–(r+1,c+1), as the client's terrain mesh builds
 * them. Differs from the bilinear `sampleHeightmap` by up to a quarter of a cell's twist; use it
 * where something must visibly meet the drawn ground (deadfall logs).
 */
export function sampleTerrainMesh(hm: Heightmap, x: number, z: number): number {
  const fx = (x - hm.centerX) / hm.cellSize + hm.cols / 2;
  const fz = (z - hm.centerZ) / hm.cellSize + hm.rows / 2;
  const cx = fx < 0 ? 0 : fx > hm.cols ? hm.cols : fx;
  const cz = fz < 0 ? 0 : fz > hm.rows ? hm.rows : fz;
  let c0 = Math.floor(cx);
  let r0 = Math.floor(cz);
  if (c0 >= hm.cols) c0 = hm.cols - 1;
  if (r0 >= hm.rows) r0 = hm.rows - 1;
  const tx = cx - c0;
  const tz = cz - r0;
  const w = hm.cols + 1;
  const h = hm.heights;
  const h00 = h[r0 * w + c0] as number;
  const h10 = h[r0 * w + c0 + 1] as number;
  const h01 = h[(r0 + 1) * w + c0] as number;
  const h11 = h[(r0 + 1) * w + c0 + 1] as number;
  if (tx + tz <= 1) return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
  return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
}
