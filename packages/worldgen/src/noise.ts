/**
 * Seeded 2D gradient noise and fractal sums, built from 32-bit integer hashing and exact
 * floating-point arithmetic only (see `det-math.ts`), so a seed gives identical terrain on the
 * server and in every browser.
 */
import { hashString } from '@fch/shared';

/** Unit gradients at 16 evenly spaced angles (literal constants, not computed with trig). */
const GRADIENTS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0.9238795325112867, 0.3826834323650898],
  [0.7071067811865476, 0.7071067811865476],
  [0.3826834323650898, 0.9238795325112867],
  [0, 1],
  [-0.3826834323650898, 0.9238795325112867],
  [-0.7071067811865476, 0.7071067811865476],
  [-0.9238795325112867, 0.3826834323650898],
  [-1, 0],
  [-0.9238795325112867, -0.3826834323650898],
  [-0.7071067811865476, -0.7071067811865476],
  [-0.3826834323650898, -0.9238795325112867],
  [0, -1],
  [0.3826834323650898, -0.9238795325112867],
  [0.7071067811865476, -0.7071067811865476],
  [0.9238795325112867, -0.3826834323650898],
];

/** The gradients as [x0, z0, x1, z1, ...], for fast lookup. */
const GRAD_FLAT = Float64Array.from(GRADIENTS.flat());

function hash2(ix: number, iz: number, salt: number): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ salt;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export interface Noise2D {
  /** Gradient noise in roughly [-1, 1]; features about 1 unit apart. */
  at(x: number, z: number): number;
  /** Fractal sum of `octaves` layers, normalized to roughly [-1, 1]. */
  fbm(x: number, z: number, octaves: number, gain?: number): number;
  /** Ridged fractal noise in [0, 1]: sharp crests. */
  ridged(x: number, z: number, octaves: number): number;
}

/** A noise field keyed by a string; different keys give unrelated fields. */
export function createNoise(key: string): Noise2D {
  const salt = hashString(key)[0];
  const G = GRAD_FLAT;
  function at(x: number, z: number): number {
    const x0 = Math.floor(x);
    const z0 = Math.floor(z);
    const fx = x - x0;
    const fz = z - z0;
    const u = fade(fx);
    const v = fade(fz);
    const g00 = (hash2(x0, z0, salt) & 15) * 2;
    const g10 = (hash2(x0 + 1, z0, salt) & 15) * 2;
    const g01 = (hash2(x0, z0 + 1, salt) & 15) * 2;
    const g11 = (hash2(x0 + 1, z0 + 1, salt) & 15) * 2;
    const n00 = (G[g00] as number) * fx + (G[g00 + 1] as number) * fz;
    const n10 = (G[g10] as number) * (fx - 1) + (G[g10 + 1] as number) * fz;
    const n01 = (G[g01] as number) * fx + (G[g01 + 1] as number) * (fz - 1);
    const n11 = (G[g11] as number) * (fx - 1) + (G[g11 + 1] as number) * (fz - 1);
    const a = n00 + (n10 - n00) * u;
    const b = n01 + (n11 - n01) * u;
    // Gradient noise peaks near ±0.7; scale so it spans about [-1, 1].
    return (a + (b - a) * v) * 1.4;
  }
  function fbm(x: number, z: number, octaves: number, gain = 0.5): number {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      // Offset each octave so lattice points do not line up.
      sum += amp * at(x * freq + o * 17.31, z * freq - o * 9.73);
      norm += amp;
      amp *= gain;
      freq *= 2.03;
    }
    return sum / norm;
  }
  function ridged(x: number, z: number, octaves: number): number {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      const n = 1 - Math.abs(at(x * freq + o * 31.7, z * freq + o * 5.1));
      sum += amp * n * n;
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  }
  return { at, fbm, ridged };
}
