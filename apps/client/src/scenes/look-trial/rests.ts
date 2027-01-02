import { type BufferGeometry, DataTexture, LinearFilter, RedFormat, Vector4 } from 'three';
import type { BuildingPlan } from './building';

/**
 * The shade under what stands on a building's floor (#485), worked out from its shapes: close and dark
 * where they touch, wide and weak under what is higher. A small map of the floor, read where the floor
 * is drawn, so that it costs the same for a stool as for a houseful.
 */
export interface Rests {
  map: DataTexture;
  /** From the building's own x and z to the map: added, then multiplied. */
  to: Vector4;
}

const SIZE = 256;
/** Past its walls the map is empty (m). */
const ROUND = 0.5;
/**
 * What is lower than `under` (m) gives a shade this dark that fades over `soft` (m); `gain`: how soon it
 * is that dark, or what is as thin as a leg would have next to none.
 */
const LAYERS = [
  { under: 0.06, soft: 0.06, dark: 0.78, gain: 3 },
  { under: 0.45, soft: 0.15, dark: 0.42, gain: 1.8 },
  { under: 1, soft: 0.28, dark: 0.4, gain: 1.3 },
] as const;

export function restsOn(plan: BuildingPlan, things: readonly BufferGeometry[]): Rests {
  const ends = plan.walls.flatMap((w) => [w.from, w.to]);
  const x0 = Math.min(...ends.map((p) => p[0])) - ROUND;
  const z0 = Math.min(...ends.map((p) => p[1])) - ROUND;
  const wide = Math.max(...ends.map((p) => p[0])) + ROUND - x0;
  const deep = Math.max(...ends.map((p) => p[1])) + ROUND - z0;
  const light = new Float32Array(SIZE * SIZE).fill(1);
  for (const { under, soft, dark, gain } of LAYERS) {
    const on = new Float32Array(SIZE * SIZE);
    for (const g of things) {
      const p = g.getAttribute('position');
      const index = g.getIndex()!;
      for (let t = 0; t < index.count; t += 3) {
        const v = [0, 1, 2].map((k) => index.getX(t + k));
        if (Math.min(...v.map((i) => p.getY(i))) > plan.floor + under) continue;
        fill(
          on,
          v.map((i) => [((p.getX(i) - x0) / wide) * SIZE, ((p.getZ(i) - z0) / deep) * SIZE]),
        );
      }
    }
    // Three times a plain mean is as good as a round one.
    for (let k = 0; k < 3; k++) {
      blur(on, 1, SIZE, Math.max(1, Math.round((soft / wide) * SIZE * 0.6)));
      blur(on, SIZE, 1, Math.max(1, Math.round((soft / deep) * SIZE * 0.6)));
    }
    for (let i = 0; i < light.length; i++) light[i]! *= 1 - dark * Math.min(1, gain * on[i]!);
  }
  const map = new DataTexture(
    Uint8Array.from(light, (v) => Math.round(255 * v)),
    SIZE,
    SIZE,
    RedFormat,
  );
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return { map, to: new Vector4(-x0, -z0, 1 / wide, 1 / deep) };
}

/** Marks the cells a triangle covers, and those its corners are in: a thin leg is not missed. */
function fill(on: Float32Array, t: number[][]): void {
  const [a, b, c] = t as [number[], number[], number[]];
  const mark = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) on[Math.floor(y) * SIZE + Math.floor(x)] = 1;
  };
  for (const [x, y] of t) mark(x!, y!);
  const area = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
  if (Math.abs(area) < 1e-6) return;
  const [xs, ys] = [t.map((p) => p[0]!), t.map((p) => p[1]!)];
  for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++)
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
      const [px, py] = [x + 0.5, y + 0.5];
      const u = ((b[0]! - px) * (c[1]! - py) - (b[1]! - py) * (c[0]! - px)) / area;
      const v = ((c[0]! - px) * (a[1]! - py) - (c[1]! - py) * (a[0]! - px)) / area;
      if (u >= 0 && v >= 0 && u + v <= 1) mark(px, py);
    }
}

/** The mean of the `r` cells on both sides, along the rows or the columns. */
function blur(on: Float32Array, step: number, line: number, r: number): void {
  const row = new Float32Array(SIZE);
  for (let l = 0; l < SIZE; l++) {
    let sum = 0;
    for (let i = 0; i < SIZE; i++) row[i] = on[l * line + i * step]!;
    for (let i = -r; i < SIZE; i++) {
      if (i + r < SIZE) sum += row[i + r]!;
      if (i - r - 1 >= 0) sum -= row[i - r - 1]!;
      if (i >= 0) on[l * line + i * step] = Math.max(0, sum / (2 * r + 1));
    }
  }
}
