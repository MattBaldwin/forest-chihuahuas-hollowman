/**
 * A small sculpting kit: a body described as soft blended volumes (a signed distance field), each
 * tied to a bone and a coat zone, and turned into one closed mesh (surface nets).
 */
export type Vec3 = readonly [number, number, number];

/** One volume of the sculpt. `d` is the distance to its surface, negative inside (metres). */
export interface Volume {
  bone: string;
  /** Blend radius with what is already there (metres). */
  soft: number;
  d(x: number, y: number, z: number): number;
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** A limb: a cone with rounded ends, optionally squashed sideways (`flat` < 1 is narrower in x). */
export function limb(a: Vec3, b: Vec3, ra: number, rb: number, flat = 1): Volume['d'] {
  const [bx, by, bz] = [(b[0] - a[0]) / flat, b[1] - a[1], b[2] - a[2]];
  const l2 = bx * bx + by * by + bz * bz;
  const rr = ra - rb;
  const a2 = Math.max(l2 - rr * rr, 1e-12);
  const il2 = 1 / l2;
  return (x, y, z) => {
    const [px, py, pz] = [(x - a[0]) / flat, y - a[1], z - a[2]];
    const t = px * bx + py * by + pz * bz;
    const w = t - l2;
    const [qx, qy, qz] = [px * l2 - bx * t, py * l2 - by * t, pz * l2 - bz * t];
    const x2 = qx * qx + qy * qy + qz * qz;
    const y2 = t * t * l2;
    const z2 = w * w * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    let d: number;
    if (Math.sign(w) * a2 * z2 > k) d = Math.sqrt(x2 + z2) * il2 - rb;
    else if (Math.sign(t) * a2 * y2 < k) d = Math.sqrt(x2 + y2) * il2 - ra;
    else d = (Math.sqrt(x2 * a2 * il2) + t * rr) * il2 - ra;
    return d * Math.min(1, flat);
  };
}

/** An egg: radii along x, y and z, turned about x by `pitch` (radians, nose up positive). */
export function egg(c: Vec3, r: Vec3, pitch = 0): Volume['d'] {
  const [cos, sin] = [Math.cos(pitch), Math.sin(pitch)];
  return (x, y, z) => {
    const px = x - c[0];
    const [dy, dz] = [y - c[1], z - c[2]];
    const py = dy * cos - dz * sin;
    const pz = dy * sin + dz * cos;
    const k0 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
    const k1 = Math.hypot(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2]));
    return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
  };
}

/** Smooth union and smooth cut. */
export function join(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b);
  const h = clamp(0.5 + (0.5 * (b - a)) / k);
  return b + (a - b) * h - k * h * (1 - h);
}
export const cut = (a: number, b: number, k: number) => -join(-a, b, k);

export interface GridMesh {
  points: Vec3[];
  /** Outward unit normals, from the field's own slope. */
  normals: Vec3[];
  indices: number[];
}

/** Surface nets over a box: one vertex per crossed cell, faces between neighbouring cells. */
export function mesh(
  field: (x: number, y: number, z: number) => number,
  lo: Vec3,
  hi: Vec3,
  cell: number,
): GridMesh {
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k]! - lo[k]!) / cell) + 1) as [
    number,
    number,
    number,
  ];
  const at = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  const v = new Float32Array(n[0] * n[1] * n[2]).fill(1);
  // Coarse blocks first: a block further from the surface than its own size holds none of it.
  const B = 6;
  for (let k0 = 0; k0 < n[2]; k0 += B)
    for (let j0 = 0; j0 < n[1]; j0 += B)
      for (let i0 = 0; i0 < n[0]; i0 += B) {
        const c = [i0, j0, k0].map((q, a) => lo[a]! + (q + B / 2) * cell) as [
          number,
          number,
          number,
        ];
        const mid = field(...c);
        const far = Math.abs(mid) > B * cell * 1.9;
        for (let k = k0; k < Math.min(k0 + B, n[2]); k++)
          for (let j = j0; j < Math.min(j0 + B, n[1]); j++)
            for (let i = i0; i < Math.min(i0 + B, n[0]); i++)
              v[at(i, j, k)] = far
                ? mid
                : field(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
      }
  const id = new Int32Array(v.length).fill(-1);
  const points: Vec3[] = [];
  for (let k = 0; k + 1 < n[2]; k++)
    for (let j = 0; j + 1 < n[1]; j++)
      for (let i = 0; i + 1 < n[0]; i++) {
        let [sx, sy, sz, hits] = [0, 0, 0, 0];
        for (let e = 0; e < 12; e++) {
          const axis = e >> 2;
          const [u, w] = [e & 1, (e >> 1) & 1];
          const p0 = axis === 0 ? [0, u, w] : axis === 1 ? [u, 0, w] : [u, w, 0];
          const p1 = [...p0];
          p1[axis] = 1;
          const a = v[at(i + p0[0]!, j + p0[1]!, k + p0[2]!)]!;
          const b = v[at(i + p1[0]!, j + p1[1]!, k + p1[2]!)]!;
          if (a < 0 === b < 0) continue;
          const t = a / (a - b);
          sx += p0[0]! + (p1[0]! - p0[0]!) * t;
          sy += p0[1]! + (p1[1]! - p0[1]!) * t;
          sz += p0[2]! + (p1[2]! - p0[2]!) * t;
          hits++;
        }
        if (!hits) continue;
        id[at(i, j, k)] =
          points.push([
            lo[0] + (i + sx / hits) * cell,
            lo[1] + (j + sy / hits) * cell,
            lo[2] + (k + sz / hits) * cell,
          ]) - 1;
      }
  const indices: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) =>
    indices.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
  for (let k = 1; k + 1 < n[2]; k++)
    for (let j = 1; j + 1 < n[1]; j++)
      for (let i = 1; i + 1 < n[0]; i++) {
        const s = v[at(i, j, k)]! < 0;
        if (s !== v[at(i + 1, j, k)]! < 0)
          quad(
            id[at(i, j - 1, k - 1)]!,
            id[at(i, j, k - 1)]!,
            id[at(i, j - 1, k)]!,
            id[at(i, j, k)]!,
            !s,
          );
        if (s !== v[at(i, j + 1, k)]! < 0)
          quad(
            id[at(i - 1, j, k - 1)]!,
            id[at(i, j, k - 1)]!,
            id[at(i - 1, j, k)]!,
            id[at(i, j, k)]!,
            s,
          );
        if (s !== v[at(i, j, k + 1)]! < 0)
          quad(
            id[at(i - 1, j - 1, k)]!,
            id[at(i, j - 1, k)]!,
            id[at(i - 1, j, k)]!,
            id[at(i, j, k)]!,
            !s,
          );
      }
  // Pull every vertex onto the surface, which also gives its normal.
  const e = cell * 0.35;
  const normals: Vec3[] = [];
  points.forEach((p, i) => {
    let q = p;
    let g: Vec3 = [0, 1, 0];
    for (let step = 0; step < 3; step++) {
      const [x, y, z] = q;
      const s = [
        field(x + e, y, z) - field(x - e, y, z),
        field(x, y + e, z) - field(x, y - e, z),
        field(x, y, z + e) - field(x, y, z - e),
      ];
      const l = Math.hypot(...s) || 1;
      g = [s[0]! / l, s[1]! / l, s[2]! / l];
      const slope = l / (2 * e);
      const d = clamp(field(x, y, z) / Math.max(slope, 0.3), -cell, cell) * 0.8;
      q = [x - g[0] * d, y - g[1] * d, z - g[2] * d];
    }
    points[i] = q;
    normals.push(g);
  });
  return { points, normals, indices };
}
