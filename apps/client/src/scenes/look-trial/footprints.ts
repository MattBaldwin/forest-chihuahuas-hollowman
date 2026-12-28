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

/** Everything a shape has between just under the ground and `tall`, seen from above. */
export function footprint(shapes: readonly BufferGeometry[], tall = 1.3): Footprint {
  const at: [number, number][] = [];
  for (const g of shapes) {
    const p = g.getAttribute('position');
    const index = g.getIndex();
    const n = index ? index.count : p.count;
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k)) as [
        number,
        number,
        number,
      ];
      const d = (u: number, v: number) => Math.hypot(p.getX(u) - p.getX(v), p.getZ(u) - p.getZ(v));
      // Points across the triangle no further apart than a cell.
      const m = Math.max(1, Math.ceil(Math.max(d(a, b), d(b, c), d(c, a)) / STEP));
      for (let j = 0; j <= m; j++)
        for (let k = 0; k <= m - j; k++) {
          const [u, v] = [j / m, k / m];
          const w = 1 - u - v;
          const y = p.getY(a) * w + p.getY(b) * u + p.getY(c) * v;
          if (y < -0.25 || y > tall) continue;
          at.push([
            p.getX(a) * w + p.getX(b) * u + p.getX(c) * v,
            p.getZ(a) * w + p.getZ(b) * u + p.getZ(c) * v,
          ]);
        }
    }
  }
  if (!at.length) return { x0: 0, z0: 0, nx: 0, nz: 0, gap: new Float32Array() };
  const min = (k: 0 | 1) => at.reduce((a, q) => Math.min(a, q[k]), Infinity) - ROUND;
  const max = (k: 0 | 1) => at.reduce((a, q) => Math.max(a, q[k]), -Infinity) + ROUND;
  const [x0, z0] = [min(0), min(1)];
  const [nx, nz] = [Math.ceil((max(0) - x0) / STEP) + 1, Math.ceil((max(1) - z0) / STEP) + 1];
  const gap = new Float32Array(nx * nz).fill(ROUND);
  const near = Math.ceil(ROUND / STEP);
  const cells = new Set(
    at.map(([x, z]) => Math.round((z - z0) / STEP) * nx + Math.round((x - x0) / STEP)),
  );
  for (const cell of cells) {
    const [cx, cz] = [cell % nx, Math.floor(cell / nx)];
    for (let j = Math.max(0, cz - near); j <= Math.min(nz - 1, cz + near); j++)
      for (let i = Math.max(0, cx - near); i <= Math.min(nx - 1, cx + near); i++) {
        const k = j * nx + i;
        gap[k] = Math.min(gap[k]!, Math.hypot(i - cx, j - cz) * STEP);
      }
  }
  return { x0, z0, nx, nz, gap };
}

/** Where everything stands that people put there: plants keep out from under all of it. */
export class Footprints {
  private readonly all: {
    f: Footprint;
    x: number;
    z: number;
    cos: number;
    sin: number;
    size: number;
    far: number;
  }[] = [];

  add(f: Footprint, x: number, z: number, yaw: number, size = 1): void {
    const far = Math.hypot(
      Math.max(Math.abs(f.x0), f.nx * STEP + f.x0),
      Math.max(Math.abs(f.z0), f.nz * STEP + f.z0),
    );
    this.all.push({ f, x, z, cos: Math.cos(yaw), sin: Math.sin(yaw), size, far: far * size });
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
    for (const { f, x: ox, z: oz, cos, sin, size, far } of this.all) {
      const [dx, dz] = [x - ox, z - oz];
      if (Math.abs(dx) > far || Math.abs(dz) > far) continue;
      const i = Math.round(((dx * cos - dz * sin) / size - f.x0) / STEP);
      const j = Math.round(((dx * sin + dz * cos) / size - f.z0) / STEP);
      if (i < 0 || j < 0 || i >= f.nx || j >= f.nz) continue;
      best = Math.min(best, f.gap[j * f.nx + i]! * size);
    }
    return best;
  }
}
