import type { BufferGeometry } from 'three';

/** Grid the footprints are drawn on, and how far round a piece they are worked out (m). */
const STEP = 0.15;
const ROUND = 2;
/** Taller than anything that stands (m): for a footprint of all of it. */
export const TALL = 40;

/** What a piece covers near the ground: metres from each spot round it to its nearest part. */
export interface Footprint {
  /** The grid's first corner, and its cells across and along. */
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  gap: Float32Array;
}

/** How far a cell is from another so many across and along (m), `NEAR` at most. */
const NEAR = Math.ceil(ROUND / STEP);
const AWAY = Float32Array.from(
  { length: (NEAR + 1) ** 2 },
  (_, k) => Math.hypot(k % (NEAR + 1), Math.floor(k / (NEAR + 1))) * STEP,
);

/** Everything a shape has between `low` (just under the ground) and `tall`, seen from above. */
export function footprint(shapes: readonly BufferGeometry[], tall = 1.3, low = -0.25): Footprint {
  // Points of it, x and z in turn.
  const at: number[] = [];
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const g of shapes) {
    const p = g.getAttribute('position').array;
    const index = g.getIndex()?.array;
    const n = index ? index.length : p.length / 3;
    for (let i = 0; i < n; i += 3) {
      const a = 3 * (index ? index[i]! : i);
      const b = 3 * (index ? index[i + 1]! : i + 1);
      const c = 3 * (index ? index[i + 2]! : i + 2);
      const [ax, ay, az] = [p[a]!, p[a + 1]!, p[a + 2]!];
      const [bx, by, bz] = [p[b]!, p[b + 1]!, p[b + 2]!];
      const [cx, cy, cz] = [p[c]!, p[c + 1]!, p[c + 2]!];
      if (Math.max(ay, by, cy) < low || Math.min(ay, by, cy) > tall) continue;
      // Points across the triangle no further apart than a cell.
      const side = Math.max(
        (ax - bx) ** 2 + (az - bz) ** 2,
        (bx - cx) ** 2 + (bz - cz) ** 2,
        (cx - ax) ** 2 + (cz - az) ** 2,
      );
      const m = Math.max(1, Math.ceil(Math.sqrt(side) / STEP));
      for (let j = 0; j <= m; j++)
        for (let k = 0; k <= m - j; k++) {
          const u = j / m;
          const v = k / m;
          const w = 1 - u - v;
          const y = ay * w + by * u + cy * v;
          if (y < low || y > tall) continue;
          const x = ax * w + bx * u + cx * v;
          const z = az * w + bz * u + cz * v;
          at.push(x, z);
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (z < z0) z0 = z;
          if (z > z1) z1 = z;
        }
    }
  }
  if (!at.length) return { x0: 0, z0: 0, nx: 0, nz: 0, gap: new Float32Array() };
  x0 -= ROUND;
  z0 -= ROUND;
  const nx = Math.ceil((x1 + ROUND - x0) / STEP) + 1;
  const nz = Math.ceil((z1 + ROUND - z0) / STEP) + 1;
  const gap = new Float32Array(nx * nz).fill(ROUND);
  for (let i = 0; i < at.length; i += 2)
    gap[Math.round((at[i + 1]! - z0) / STEP) * nx + Math.round((at[i]! - x0) / STEP)] = 0;
  for (let cz = 0; cz < nz; cz++)
    for (let cx = 0; cx < nx; cx++) {
      const o = cz * nx + cx;
      // Only from its rim: that is where the nearest part of it to anything outside is.
      if (gap[o] !== 0 || !(gap[o - 1] || gap[o + 1] || gap[o - nx] || gap[o + nx])) continue;
      const [i0, i1] = [Math.max(0, cx - NEAR), Math.min(nx - 1, cx + NEAR)];
      for (let j = Math.max(0, cz - NEAR); j <= Math.min(nz - 1, cz + NEAR); j++) {
        const row = Math.abs(j - cz) * (NEAR + 1);
        for (let i = i0; i <= i1; i++) {
          const d = AWAY[row + Math.abs(i - cx)]!;
          if (d < gap[j * nx + i]!) gap[j * nx + i] = d;
        }
      }
    }
  return { x0, z0, nx, nz, gap };
}

interface Laid {
  f: Footprint;
  x: number;
  z: number;
  cos: number;
  sin: number;
  size: number;
  far: number;
}
const SQUARE = 3;
const square = (i: number, j: number): number => (i + 0x8000) * 0x10000 + j + 0x8000;

/** Where everything stands that people put there: plants keep out from under all of it. */
export class Footprints {
  /** By square of the ground, `SQUARE` metres wide: all that may be near a spot in it. */
  private readonly squares = new Map<number, Laid[]>();

  add(f: Footprint, x: number, z: number, yaw: number, size = 1): void {
    const far = Math.hypot(
      Math.max(Math.abs(f.x0), f.nx * STEP + f.x0),
      Math.max(Math.abs(f.z0), f.nz * STEP + f.z0),
    );
    const laid = { f, x, z, cos: Math.cos(yaw), sin: Math.sin(yaw), size, far: far * size };
    const [i0, i1] = [x - laid.far, x + laid.far].map((v) => Math.floor(v / SQUARE)) as [
      number,
      number,
    ];
    const [j0, j1] = [z - laid.far, z + laid.far].map((v) => Math.floor(v / SQUARE)) as [
      number,
      number,
    ];
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const key = square(i, j);
        const there = this.squares.get(key);
        if (there) there.push(laid);
        else this.squares.set(key, [laid]);
      }
  }

  /** Whether a shape put here would come within `room` metres of anything. */
  meets(f: Footprint, x: number, z: number, yaw: number, size = 1, room = 0.15): boolean {
    const [cos, sin] = [Math.cos(yaw) * size, Math.sin(yaw) * size];
    for (let k = 0; k < f.gap.length; k++) {
      if (f.gap[k] !== 0) continue;
      const [a, b] = [f.x0 + STEP * (k % f.nx), f.z0 + STEP * Math.floor(k / f.nx)];
      if (this.gap(x + a * cos + b * sin, z + b * cos - a * sin) <= room) return true;
    }
    return false;
  }

  /** Those of `list` that stay `room` metres clear of everything, each by its own size (m). */
  clear<T extends { x: number; z: number; size: number }>(list: readonly T[], room: number): T[] {
    return list.filter((p) => this.gap(p.x, p.z) > p.size + room);
  }

  /** Metres to the nearest part of anything, `ROUND` at most. */
  gap(x: number, z: number): number {
    let best = ROUND;
    const near = this.squares.get(square(Math.floor(x / SQUARE), Math.floor(z / SQUARE)));
    if (!near) return best;
    for (const { f, x: ox, z: oz, cos, sin, size, far } of near) {
      const dx = x - ox;
      const dz = z - oz;
      if (Math.abs(dx) > far || Math.abs(dz) > far) continue;
      const i = Math.round(((dx * cos - dz * sin) / size - f.x0) / STEP);
      const j = Math.round(((dx * sin + dz * cos) / size - f.z0) / STEP);
      if (i < 0 || j < 0 || i >= f.nx || j >= f.nz) continue;
      best = Math.min(best, f.gap[j * f.nx + i]! * size);
    }
    return best;
  }
}
