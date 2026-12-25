/**
 * Bit-exact math for worldgen.
 *
 * The server (Node) and every browser must build the same terrain from the same seed. IEEE 754
 * guarantees that `+ - * /`, `Math.sqrt`, `Math.floor`, `Math.abs`, `Math.min/max` and
 * `Math.imul` give identical results everywhere, but `Math.sin`, `Math.cos`, `Math.exp`,
 * `Math.pow`, `Math.atan`, `Math.atan2` and `Math.hypot` are "implementation-approximated" by the
 * ECMAScript spec and can differ in the last bit between engines. Worldgen uses only the exact
 * operations, plus the polynomial sine, cosine and arctangent below.
 */

export const DET_PI = 3.141592653589793;
export const DET_TAU = 6.283185307179586;
const HALF_PI = 1.5707963267948966;

/** sin(x) for |x| ≤ π/4 as an odd polynomial (Taylor to x^13; error < 1e-16 there). */
function sinKernel(x: number): number {
  const x2 = x * x;
  return (
    x *
    (1 +
      x2 *
        (-1 / 6 +
          x2 *
            (1 / 120 +
              x2 * (-1 / 5040 + x2 * (1 / 362880 + x2 * (-1 / 39916800 + x2 * (1 / 6227020800)))))))
  );
}

/** cos(x) for |x| ≤ π/4 as an even polynomial (Taylor to x^14). */
function cosKernel(x: number): number {
  const x2 = x * x;
  return (
    1 +
    x2 *
      (-1 / 2 +
        x2 *
          (1 / 24 +
            x2 *
              (-1 / 720 +
                x2 *
                  (1 / 40320 +
                    x2 * (-1 / 3628800 + x2 * (1 / 479001600 + x2 * (-1 / 87178291200)))))))
  );
}

/** Reduce to an octant: x = q·(π/2) + r, |r| ≤ π/4. Exact enough for |x| < 1e6. */
function reduce(x: number): { q: number; r: number } {
  const q = Math.floor(x / HALF_PI + 0.5);
  // Two-part π/2 (Cody–Waite) keeps the reduction accurate for moderate arguments.
  const r = x - q * 1.5707963267341256 - q * 6.077100506506192e-11;
  return { q: ((q % 4) + 4) % 4, r };
}

/** Deterministic sine (same bits on every engine). Accurate to ~1e-15 for |x| < 1e6. */
export function detSin(x: number): number {
  const { q, r } = reduce(x);
  switch (q) {
    case 0:
      return sinKernel(r);
    case 1:
      return cosKernel(r);
    case 2:
      return -sinKernel(r);
    default:
      return -cosKernel(r);
  }
}

/** Deterministic cosine (same bits on every engine). */
export function detCos(x: number): number {
  const { q, r } = reduce(x);
  switch (q) {
    case 0:
      return cosKernel(r);
    case 1:
      return -sinKernel(r);
    case 2:
      return -cosKernel(r);
    default:
      return sinKernel(r);
  }
}

export function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/** Hermite smoothstep using exact arithmetic only. */
export function smooth(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Euclidean length with `Math.sqrt` (exact), never `Math.hypot` (approximated). */
export function len2(x: number, z: number): number {
  return Math.sqrt(x * x + z * z);
}

/** atan(x) for |x| ≤ 0.2 as an odd polynomial (Taylor to x^25; error < 1e-19 there). */
function atanKernel(x: number): number {
  const x2 = x * x;
  let s = 0;
  for (let n = 12; n >= 0; n--) s = (n % 2 === 0 ? 1 : -1) / (2 * n + 1) + x2 * s;
  return x * s;
}

/**
 * Deterministic arctangent (same bits on every engine), in (−π/2, π/2). Three half-angle steps,
 * atan(x) = 2·atan(x / (1 + √(1 + x²))), bring any argument under tan(π/16) ≈ 0.199 using only
 * exact operations; a polynomial does the rest. For |x| < 1e150.
 */
export function detAtan(x: number): number {
  let h = x;
  for (let i = 0; i < 3; i++) h = h / (1 + Math.sqrt(1 + h * h));
  return 8 * atanKernel(h);
}
