import type { Rng } from '@fch/shared';
import { DET_TAU, detCos, detSin } from '../det-math';

/**
 * Bridson's Poisson-disc sampling over a disc of `extent` around the camp, with a spacing that
 * varies by position (`spacing(x, z)`, in metres; return 0 to leave a place empty). No two
 * samples are closer than the larger of their two spacings, and the disc is filled until no
 * more fit. Uses only IEEE-exact arithmetic and worldgen's own sine and cosine, so every engine
 * gets the same samples.
 *
 * Saturated Bridson sampling packs about `POISSON_PACKING / spacing²` samples per m², so a
 * density `d` per m² needs a spacing of `sqrt(POISSON_PACKING / d)` (see `spacingFor`).
 */
export function poissonDisc(
  rng: Rng,
  extent: number,
  minSpacing: number,
  maxSpacing: number,
  spacing: (x: number, z: number) => number,
  attempts = 12,
): { x: number[]; z: number[] } {
  const cell = minSpacing / Math.SQRT2;
  const n = Math.ceil((2 * extent) / cell) + 1;
  const grid = new Int32Array(n * n).fill(-1);
  const reach = Math.ceil(maxSpacing / cell);
  const xs: number[] = [];
  const zs: number[] = [];
  const rs: number[] = [];
  const real: boolean[] = [];
  const active: number[] = [];
  const e2 = extent * extent;
  const cellOf = (v: number) => Math.floor((v + extent) / cell);

  const fits = (x: number, z: number, r: number): boolean => {
    const cx = cellOf(x);
    const cz = cellOf(z);
    for (let dz = -reach; dz <= reach; dz++) {
      const row = cz + dz;
      if (row < 0 || row >= n) continue;
      for (let dx = -reach; dx <= reach; dx++) {
        const col = cx + dx;
        if (col < 0 || col >= n) continue;
        const j = grid[row * n + col] as number;
        if (j < 0) continue;
        const ox = x - (xs[j] as number);
        const oz = z - (zs[j] as number);
        const rr = r > (rs[j] as number) ? r : (rs[j] as number);
        if (ox * ox + oz * oz < rr * rr) return false;
      }
    }
    return true;
  };
  const add = (x: number, z: number, r: number, keep: boolean) => {
    const i = xs.length;
    xs.push(x);
    zs.push(z);
    rs.push(r);
    real.push(keep);
    active.push(i);
    grid[cellOf(z) * n + cellOf(x)] = i;
  };

  // Seed from several points so empty regions (spacing 0) cannot wall off the rest.
  for (let s = 0; s < 64; s++) {
    const x = rng.float(-extent, extent);
    const z = rng.float(-extent, extent);
    const r = Math.min(spacing(x, z), maxSpacing);
    if (x * x + z * z <= e2 && r > 0 && fits(x, z, r)) add(x, z, r, true);
  }
  while (active.length > 0) {
    const k = rng.int(0, active.length - 1);
    const i = active[k] as number;
    const r = rs[i] as number;
    let placed = false;
    for (let a = 0; a < attempts; a++) {
      const th = rng.float(0, DET_TAU);
      const d = r * (1 + rng.next());
      const x = (xs[i] as number) + d * detCos(th);
      const z = (zs[i] as number) + d * detSin(th);
      if (x * x + z * z > e2) continue;
      let rc = spacing(x, z);
      // An empty place still passes the walk on, so the fill crosses it.
      const empty = !(rc > 0);
      if (empty) rc = r;
      if (rc < minSpacing) rc = minSpacing;
      // The neighbour search reaches only `maxSpacing`; never ask for more.
      if (rc > maxSpacing) rc = maxSpacing;
      if (!fits(x, z, rc)) continue;
      add(x, z, rc, !empty);
      placed = true;
      break;
    }
    if (!placed) {
      active[k] = active[active.length - 1] as number;
      active.pop();
    }
  }
  // Drop the walk-on samples in empty places.
  const ox: number[] = [];
  const oz: number[] = [];
  for (let i = 0; i < xs.length; i++) {
    if (real[i]) {
      ox.push(xs[i] as number);
      oz.push(zs[i] as number);
    }
  }
  return { x: ox, z: oz };
}

/** Samples per m² × spacing² for saturated Bridson sampling (measured; see poisson tests). */
export const POISSON_PACKING = 0.6;

/** The spacing that gives `perHectare` samples per hectare, or 0 for none. */
export function spacingFor(perHectare: number): number {
  return perHectare > 0 ? Math.sqrt((POISSON_PACKING * 10000) / perHectare) : 0;
}
