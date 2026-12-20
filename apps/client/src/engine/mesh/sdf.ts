/**
 * Signed distance fields for procedural creature meshes (#137). A field is a list of primitives
 * combined in order (smooth union, then smooth subtraction and intersection), so limbs and torso
 * blend into one continuous surface instead of separate parts. Every function here is pure; any
 * randomness comes from the caller's seeded RNG (`@fch/shared`), never `Math.random()`.
 */

export type V3 = readonly [number, number, number];

/** An axis-aligned box: `[minX, minY, minZ, maxX, maxY, maxZ]`. */
export type Bounds = readonly [number, number, number, number, number, number];

export interface Primitive {
  /** Signed distance from the point to this shape (negative inside). */
  readonly d: (x: number, y: number, z: number) => number;
  /** Where `d` can matter: outside this box the primitive is ignored. */
  readonly bounds: Bounds;
  /** How the primitive combines with everything before it. */
  readonly op: 'union' | 'subtract' | 'intersect';
  /** Blend radius of the smooth operation, metres. */
  readonly k: number;
  /** The bone that carries this part (skin weights). */
  readonly bone: number;
  /** Linear RGB base colour of this part. */
  readonly color: V3;
}

/** Polynomial smooth minimum (blend radius `k`). */
export function smin(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Smooth subtraction of `b` from `a`. */
export function ssub(a: number, b: number, k: number): number {
  return -smin(-a, b, k);
}

/** Smooth intersection. */
export function sint(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}

/**
 * A cone with rounded ends between `a` (radius `ra`) and `b` (radius `rb`): a tapered limb
 * segment (exact distance, after Inigo Quilez).
 */
export function roundCone(a: V3, b: V3, ra: number, rb: number) {
  const bax = b[0] - a[0];
  const bay = b[1] - a[1];
  const baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = ra - rb;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  return (x: number, y: number, z: number): number => {
    const pax = x - a[0];
    const pay = y - a[1];
    const paz = z - a[2];
    const yy = pax * bax + pay * bay + paz * baz;
    const zz = yy - l2;
    const qx = pax * l2 - bax * yy;
    const qy = pay * l2 - bay * yy;
    const qz = paz * l2 - baz * yy;
    const x2 = qx * qx + qy * qy + qz * qz;
    const y2 = yy * yy * l2;
    const z2 = zz * zz * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra;
  };
}

/** A 3×3 rotation as rows, mapping world offsets into a shape's local frame. */
export type Basis = readonly [V3, V3, V3];

export const IDENTITY: Basis = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/** A basis whose local +y points along `up` and local +z leans toward `forward`. */
export function basisFrom(up: V3, forward: V3): Basis {
  const u = norm(up);
  const f0 = norm(forward);
  const d = f0[0] * u[0] + f0[1] * u[1] + f0[2] * u[2];
  const f = norm([f0[0] - u[0] * d, f0[1] - u[1] * d, f0[2] - u[2] * d]);
  const r = cross(u, f);
  return [r, u, f];
}

export function norm(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** Map a world point into a local frame at `c` with basis `m`. */
export function toLocal(m: Basis, c: V3, x: number, y: number, z: number): V3 {
  const dx = x - c[0];
  const dy = y - c[1];
  const dz = z - c[2];
  return [
    m[0][0] * dx + m[0][1] * dy + m[0][2] * dz,
    m[1][0] * dx + m[1][1] * dy + m[1][2] * dz,
    m[2][0] * dx + m[2][1] * dy + m[2][2] * dz,
  ];
}

/** Approximate distance to an ellipsoid with radii `r` (in its local frame). */
export function ellipsoidLocal(p: V3, r: V3): number {
  const k0 = Math.hypot(p[0] / r[0], p[1] / r[1], p[2] / r[2]);
  const k1 = Math.hypot(p[0] / (r[0] * r[0]), p[1] / (r[1] * r[1]), p[2] / (r[2] * r[2]));
  if (k1 === 0) return -Math.min(r[0], r[1], r[2]);
  return (k0 * (k0 - 1)) / k1;
}

/** Bounds of a sphere-swept segment, padded. */
export function segmentBounds(a: V3, b: V3, r: number, pad: number): Bounds {
  const e = r + pad;
  return [
    Math.min(a[0], b[0]) - e,
    Math.min(a[1], b[1]) - e,
    Math.min(a[2], b[2]) - e,
    Math.max(a[0], b[0]) + e,
    Math.max(a[1], b[1]) + e,
    Math.max(a[2], b[2]) + e,
  ];
}

export function sphereBounds(c: V3, r: number): Bounds {
  return [c[0] - r, c[1] - r, c[2] - r, c[0] + r, c[1] + r, c[2] + r];
}

const inside = (b: Bounds, x: number, y: number, z: number) =>
  x >= b[0] && y >= b[1] && z >= b[2] && x <= b[3] && y <= b[4] && z <= b[5];

/** Distance returned far from every primitive. */
export const FAR = 1;

/**
 * A field built from primitives, with a coarse spatial index so a lookup only visits the
 * primitives whose bounds reach the point. `detail` adds sub-surface relief (bark) near the
 * surface; it is part of the field, so the mesh and its normals agree.
 */
export class Field {
  readonly prims: readonly Primitive[];
  private readonly cell: number;
  private readonly origin: V3;
  private readonly dims: V3;
  private readonly buckets: Int32Array[];
  readonly bounds: Bounds;
  private readonly detail: ((x: number, y: number, z: number) => number) | null;

  constructor(
    prims: readonly Primitive[],
    detail: ((x: number, y: number, z: number) => number) | null = null,
    cell = 0.1,
  ) {
    this.prims = prims;
    this.detail = detail;
    this.cell = cell;
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const p of prims) {
      if (p.op !== 'union') continue;
      for (let i = 0; i < 3; i++) {
        b[i] = Math.min(b[i]!, p.bounds[i]!);
        b[i + 3] = Math.max(b[i + 3]!, p.bounds[i + 3]!);
      }
    }
    this.bounds = b as unknown as Bounds;
    this.origin = [b[0]!, b[1]!, b[2]!];
    this.dims = [
      Math.max(1, Math.ceil((b[3]! - b[0]!) / cell)),
      Math.max(1, Math.ceil((b[4]! - b[1]!) / cell)),
      Math.max(1, Math.ceil((b[5]! - b[2]!) / cell)),
    ];
    const lists: number[][] = Array.from(
      { length: this.dims[0] * this.dims[1] * this.dims[2] },
      () => [],
    );
    prims.forEach((p, i) => {
      const [x0, y0, z0] = this.coord(p.bounds[0], p.bounds[1], p.bounds[2]);
      const [x1, y1, z1] = this.coord(p.bounds[3], p.bounds[4], p.bounds[5]);
      for (let z = z0; z <= z1; z++)
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) lists[this.index(x, y, z)]!.push(i);
    });
    this.buckets = lists.map((l) => Int32Array.from(l));
  }

  private coord(x: number, y: number, z: number): [number, number, number] {
    const c = (v: number, o: number, n: number) =>
      Math.min(n - 1, Math.max(0, Math.floor((v - o) / this.cell)));
    return [
      c(x, this.origin[0], this.dims[0]),
      c(y, this.origin[1], this.dims[1]),
      c(z, this.origin[2], this.dims[2]),
    ];
  }

  private index(x: number, y: number, z: number): number {
    return x + this.dims[0] * (y + this.dims[1] * z);
  }

  /** The primitives that can affect a point, in order. */
  candidates(x: number, y: number, z: number): Int32Array {
    const [cx, cy, cz] = this.coord(x, y, z);
    return this.buckets[this.index(cx, cy, cz)]!;
  }

  /** The field's signed distance at a point. */
  at(x: number, y: number, z: number): number {
    let d = FAR;
    for (const i of this.candidates(x, y, z)) {
      const p = this.prims[i]!;
      if (!inside(p.bounds, x, y, z)) continue;
      const v = p.d(x, y, z);
      if (p.op === 'union') d = smin(d, v, p.k);
      else if (p.op === 'subtract') d = ssub(d, v, p.k);
      else d = sint(d, v, p.k);
    }
    if (this.detail && d < 0.05 && d > -0.05) d += this.detail(x, y, z);
    return d;
  }

  /** Outward unit normal from the field's gradient. */
  normal(x: number, y: number, z: number, h = 0.003): V3 {
    return norm([
      this.at(x + h, y, z) - this.at(x - h, y, z),
      this.at(x, y + h, z) - this.at(x, y - h, z),
      this.at(x, y, z + h) - this.at(x, y, z - h),
    ]);
  }
}

/** Integer hash to [0, 1), deterministic for a given seed. */
function hash3(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x1b873593) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 0x1_0000_0000;
}

/** Smooth 3D value noise in [0, 1), seeded. */
export function valueNoise(x: number, y: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const f = (t: number) => t * t * (3 - 2 * t);
  const u = f(x - xi);
  const v = f(y - yi);
  const w = f(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz, seed);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}
