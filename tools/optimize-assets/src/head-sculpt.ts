/**
 * Re-sculpt a player head at build time (issue #151). The source heads are about 400 flat
 * triangles with eyes and brows painted on as black slabs, and the women's head is open behind
 * the hairline (ADR 0013 grafted the men's cranium on as a separate scalp). Smoothing those
 * triangles keeps the planar nose, jaw and cheeks, so instead the head becomes a field:
 *
 * 1. A signed distance field of every skin surface (the head, and the scalp graft where there is
 *    one), each signed by angle-weighted pseudo-normals, joined by union. One closed skull, so the
 *    scalp seam is gone.
 * 2. Eye sockets carved out where the painted eyes were.
 * 3. A Gaussian blur of the field: it rounds the nose, jaw and cheekbone edges while the overall
 *    shape (and the hair caps fitted to the cranium) stays put.
 * 4. Re-meshed with surface nets, relaxed, reduced to a triangle budget and auto-smoothed.
 * 5. Skin weights and the skin/lip material groups are carried over from the nearest source
 *    vertices and triangles, so the head still rides the same Head, Neck and Chest joints.
 *
 * Real eyeballs (sclera, iris and pupil from `eye.png`, glossy enough for a catchlight) sit in
 * the sockets, and the brows become thin alpha-tested hair cards on the new surface.
 *
 * Everything here works in Head-bone space (y up, z forward), like the rest of the head pipeline.
 */
import type { Document, Material, Node } from '@gltf-transform/core';
import { HEAD_BONE, inverseBindOf, type Piece } from './player-bodies';
import { autoSmooth, decimate, groupOf, taubin, type Vec3, weld } from './smooth-mesh';

/** A regular grid of samples: `values[i + nx * (j + ny * k)]` is at `min + (i, j, k) * cell`. */
export interface Grid {
  min: Vec3;
  cell: number;
  dims: [number, number, number];
}

export interface Soup {
  positions: Float32Array;
  indices: Uint32Array;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const norm = (a: Vec3): Vec3 => scale(a, 1 / (len(a) || 1));
const at = (p: ArrayLike<number>, i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];

/** A grid around `positions`, with `margin` cells to spare on every side. */
export function gridAround(positions: Float32Array, cell: number, margin: number): Grid {
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a]!, positions[i + a]!);
      hi[a] = Math.max(hi[a]!, positions[i + a]!);
    }
  }
  const min = lo.map((v) => v - margin * cell) as Vec3;
  const dims = [0, 1, 2].map((a) => Math.ceil((hi[a]! - lo[a]!) / cell) + 2 * margin + 1) as [
    number,
    number,
    number,
  ];
  return { min, cell, dims };
}

/**
 * Closest point on triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5), and the
 * feature it lies on: 0 the face, 1–3 a vertex (a, b, c), 4–6 an edge (ab, bc, ca).
 */
export function closestOnTriangle(p: Vec3, a: Vec3, b: Vec3, c: Vec3): [Vec3, number] {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return [a, 1];
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return [b, 2];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return [add(a, scale(ab, d1 / (d1 - d3))), 4];
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return [c, 3];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return [add(a, scale(ac, d2 / (d2 - d6))), 6];
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return [add(b, scale(sub(c, b), w)), 5];
  }
  const denom = 1 / (va + vb + vc);
  return [add(a, add(scale(ab, vb * denom), scale(ac, vc * denom))), 0];
}

/**
 * The signed distance to a triangle soup, within `band` (world units) of its surface; NaN
 * further out. The sign comes from angle-weighted pseudo-normals (Bærentzen and Aanæs), which
 * stay right at edges and corners of a closed or nearly closed surface.
 */
export function signedField(soup: Soup, grid: Grid, band: number): Float32Array {
  // Weld at a millionth of the mesh's extent (the sources use tiny units).
  let extent = 0;
  for (let i = 0; i < soup.positions.length; i++) {
    extent = Math.max(extent, Math.abs(soup.positions[i]!));
  }
  const mesh = weld(
    {
      positions: soup.positions,
      indices: soup.indices,
      groups: new Uint16Array(soup.indices.length / 3),
    },
    1e6 / (extent || 1),
  );
  const P = mesh.positions;
  const I = mesh.indices;
  const triCount = I.length / 3;
  const vertexN = new Float64Array(P.length);
  const faceN: Vec3[] = [];
  const edgeN = new Map<string, Vec3>();
  const edgeKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (let t = 0; t < triCount; t++) {
    const ids = [I[t * 3]!, I[t * 3 + 1]!, I[t * 3 + 2]!];
    const [a, b, c] = ids.map((i) => at(P, i)) as [Vec3, Vec3, Vec3];
    const n = norm(cross(sub(b, a), sub(c, a)));
    faceN.push(n);
    const corners: [Vec3, Vec3, Vec3][] = [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ];
    corners.forEach(([o, u, v], k) => {
      const angle = Math.acos(Math.max(-1, Math.min(1, dot(norm(sub(u, o)), norm(sub(v, o))))));
      for (let x = 0; x < 3; x++) vertexN[ids[k]! * 3 + x]! += n[x]! * angle;
    });
    for (let k = 0; k < 3; k++) {
      const key = edgeKey(ids[k]!, ids[(k + 1) % 3]!);
      edgeN.set(key, add(edgeN.get(key) ?? [0, 0, 0], n));
    }
  }
  const { min, cell, dims } = grid;
  const [nx, ny, nz] = dims;
  const out = new Float32Array(nx * ny * nz).fill(NaN);
  const reach = Math.ceil(band / cell);
  for (let t = 0; t < triCount; t++) {
    const ids = [I[t * 3]!, I[t * 3 + 1]!, I[t * 3 + 2]!];
    const [a, b, c] = ids.map((i) => at(P, i)) as [Vec3, Vec3, Vec3];
    const lo = [0, 1, 2].map((x) =>
      Math.max(0, Math.floor((Math.min(a[x]!, b[x]!, c[x]!) - min[x]!) / cell) - reach),
    );
    const hi = [0, 1, 2].map((x) =>
      Math.min(dims[x]! - 1, Math.ceil((Math.max(a[x]!, b[x]!, c[x]!) - min[x]!) / cell) + reach),
    );
    for (let k = lo[2]!; k <= hi[2]!; k++) {
      for (let j = lo[1]!; j <= hi[1]!; j++) {
        for (let i = lo[0]!; i <= hi[0]!; i++) {
          const p: Vec3 = [min[0] + i * cell, min[1] + j * cell, min[2] + k * cell];
          const [q, feature] = closestOnTriangle(p, a, b, c);
          const d = len(sub(p, q));
          if (d > band) continue;
          const idx = i + nx * (j + ny * k);
          const current = out[idx]!;
          if (!Number.isNaN(current) && Math.abs(current) <= d) continue;
          let n: Vec3;
          if (feature === 0) n = faceN[t]!;
          else if (feature <= 3) n = at(vertexN, ids[feature - 1]!);
          else n = edgeN.get(edgeKey(ids[feature - 4]!, ids[(feature - 3) % 3]!))!;
          out[idx] = dot(sub(p, q), n) >= 0 ? d : -d;
        }
      }
    }
  }
  return out;
}

/** The union of fields (the smaller distance wins; NaN is "unknown, far away"). */
export function unionFields(fields: readonly Float32Array[]): Float32Array {
  const out = new Float32Array(fields[0]!.length).fill(NaN);
  for (const f of fields) {
    for (let i = 0; i < out.length; i++) {
      const v = f[i]!;
      if (Number.isNaN(v)) continue;
      const o = out[i]!;
      if (Number.isNaN(o) || v < o) out[i] = v;
    }
  }
  return out;
}

/**
 * Give every unknown (NaN) sample a sign. A sample is inside when a ray from it along at least
 * five of the six axis directions meets the surface (a known sample) before leaving the grid:
 * unlike a flood fill from outside, small gaps in an open source surface (the women's head under
 * its hair) can't let the outside in. Rows where `blocked` holds (below the neck cut) count as
 * surface inside the neck's footprint, so the open neck doesn't let the outside in either. Below the cut, the field then continues the neck
 * straight down, so blurring doesn't pinch it in where it is cut.
 */
export function fillUnknown(
  field: Float32Array,
  grid: Grid,
  band: number,
  blocked: (j: number) => boolean,
): void {
  const [nx, ny, nz] = grid.dims;
  const hits = new Uint8Array(field.length);
  let firstOpen = 0;
  while (firstOpen < ny && blocked(firstOpen)) firstOpen++;
  // The neck's footprint: cells of the first open row that the outside can't reach in that row.
  const neck = new Uint8Array(nx * nz).fill(1);
  if (firstOpen < ny) {
    const stack: number[] = [];
    const visit = (i: number, k: number) => {
      const c = i + nx * k;
      if (!neck[c]) return;
      const v = field[i + nx * (firstOpen + ny * k)]!;
      if (!Number.isNaN(v) && v <= 0) return;
      neck[c] = 0;
      stack.push(c);
    };
    for (let i = 0; i < nx; i++) {
      visit(i, 0);
      visit(i, nz - 1);
    }
    for (let k = 0; k < nz; k++) {
      visit(0, k);
      visit(nx - 1, k);
    }
    while (stack.length) {
      const c = stack.pop()!;
      const i = c % nx;
      const k = Math.floor(c / nx);
      if (i > 0) visit(i - 1, k);
      if (i < nx - 1) visit(i + 1, k);
      if (k > 0) visit(i, k - 1);
      if (k < nz - 1) visit(i, k + 1);
    }
  }
  const solid = (idx: number, j: number) => {
    if (!Number.isNaN(field[idx]!)) return true;
    if (!blocked(j)) return false;
    const i = idx % nx;
    const k = Math.floor(idx / (nx * ny));
    return neck[i + nx * k] === 1;
  };
  const scan = (
    count: number,
    length: number,
    index: (line: number, s: number) => number,
    jOf: (line: number, s: number) => number,
  ) => {
    for (let line = 0; line < count; line++) {
      let seen = false;
      for (let s = 0; s < length; s++) {
        const idx = index(line, s);
        if (seen) hits[idx]!++;
        if (solid(idx, jOf(line, s))) seen = true;
      }
      seen = false;
      for (let s = length - 1; s >= 0; s--) {
        const idx = index(line, s);
        if (seen) hits[idx]!++;
        if (solid(idx, jOf(line, s))) seen = true;
      }
    }
  };
  scan(
    ny * nz,
    nx,
    (l, s) => s + nx * l,
    (l) => l % ny,
  );
  scan(
    nx * nz,
    ny,
    (l, s) => (l % nx) + nx * (s + ny * Math.floor(l / nx)),
    (_, s) => s,
  );
  scan(
    nx * ny,
    nz,
    (l, s) => l + nx * ny * s,
    (l) => Math.floor(l / nx),
  );
  for (let i = 0; i < field.length; i++) {
    if (Number.isNaN(field[i]!)) field[i] = hits[i]! >= 5 ? -band : band;
  }
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < firstOpen; j++) {
      for (let i = 0; i < nx; i++) {
        field[i + nx * (j + ny * k)] = field[i + nx * (firstOpen + ny * k)]!;
      }
    }
  }
}

/** Polynomial smooth maximum (Quílez): max(a, b) with a rounded blend of width k. */
export function smoothMax(a: number, b: number, k: number): number {
  const h = Math.max(0, Math.min(1, 0.5 - (0.5 * (b - a)) / k));
  return b * (1 - h) + a * h + k * h * (1 - h);
}

/** A separable Gaussian blur of a field, in place (`sigma` in cells). */
export function blurField(field: Float32Array, grid: Grid, sigma: number): void {
  const r = Math.ceil(sigma * 3);
  const kernel = Array.from({ length: 2 * r + 1 }, (_, i) =>
    Math.exp(-((i - r) ** 2) / (2 * sigma ** 2)),
  );
  const total = kernel.reduce((a, b) => a + b, 0);
  const w = kernel.map((k) => k / total);
  const [nx, ny, nz] = grid.dims;
  const strides = [1, nx, nx * ny];
  const sizes = [nx, ny, nz];
  const tmp = new Float32Array(field.length);
  for (let axis = 0; axis < 3; axis++) {
    const s = strides[axis]!;
    const n = sizes[axis]!;
    for (let idx = 0; idx < field.length; idx++) {
      const pos = Math.floor(idx / s) % n;
      let acc = 0;
      for (let o = -r; o <= r; o++) {
        const q = Math.min(n - 1, Math.max(0, pos + o));
        acc += field[idx + (q - pos) * s]! * w[o + r]!;
      }
      tmp[idx] = acc;
    }
    field.set(tmp);
  }
}

/** Trilinear sample of a field at p (clamped to the grid). */
export function sampleField(field: Float32Array, grid: Grid, p: Vec3): number {
  const [nx, ny, nz] = grid.dims;
  const g = [0, 1, 2].map((a) =>
    Math.min(grid.dims[a]! - 1.001, Math.max(0, (p[a]! - grid.min[a]!) / grid.cell)),
  );
  const [i, j, k] = g.map(Math.floor) as [number, number, number];
  const [fx, fy, fz] = [g[0]! - i, g[1]! - j, g[2]! - k];
  const v = (a: number, b: number, c: number) =>
    field[Math.min(nx - 1, i + a) + nx * (Math.min(ny - 1, j + b) + ny * Math.min(nz - 1, k + c))]!;
  const x00 = v(0, 0, 0) * (1 - fx) + v(1, 0, 0) * fx;
  const x10 = v(0, 1, 0) * (1 - fx) + v(1, 1, 0) * fx;
  const x01 = v(0, 0, 1) * (1 - fx) + v(1, 0, 1) * fx;
  const x11 = v(0, 1, 1) * (1 - fx) + v(1, 1, 1) * fx;
  return (x00 * (1 - fy) + x10 * fy) * (1 - fz) + (x01 * (1 - fy) + x11 * fy) * fz;
}

/** The field's gradient at p (central differences), normalized: the outward normal. */
export function fieldNormal(field: Float32Array, grid: Grid, p: Vec3): Vec3 {
  const h = grid.cell * 0.5;
  const d = (axis: number) => {
    const a = [...p] as Vec3;
    const b = [...p] as Vec3;
    a[axis]! += h;
    b[axis]! -= h;
    return sampleField(field, grid, a) - sampleField(field, grid, b);
  };
  return norm([d(0), d(1), d(2)]);
}

/** Move p onto the zero surface of a field, then `offset` out along its normal. */
export function projectToSurface(field: Float32Array, grid: Grid, p: Vec3, offset = 0): Vec3 {
  let q = p;
  for (let step = 0; step < 6; step++) {
    const n = fieldNormal(field, grid, q);
    q = sub(q, scale(n, sampleField(field, grid, q)));
  }
  return add(q, scale(fieldNormal(field, grid, q), offset));
}

/**
 * Naive surface nets: one vertex per cell the surface passes through (the mean of its edge
 * crossings), one quad per grid edge it crosses. Cells where `keep` fails (below the neck cut)
 * get no vertex, which leaves the surface open there. Triangles face out (down the gradient of
 * the field).
 */
export function surfaceNets(
  field: Float32Array,
  grid: Grid,
  keep: (p: Vec3) => boolean = () => true,
): Soup {
  const { min, cell, dims } = grid;
  const [nx, ny, nz] = dims;
  const id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const vertexOf = new Int32Array(nx * ny * nz).fill(-1);
  const positions: number[] = [];
  const corner = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [0, 1, 1],
    [1, 1, 1],
  ] as const;
  const edges = [
    [0, 1],
    [2, 3],
    [4, 5],
    [6, 7],
    [0, 2],
    [1, 3],
    [4, 6],
    [5, 7],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ] as const;
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const v = corner.map(([a, b, c]) => field[id(i + a, j + b, k + c)]!);
        const inside = v.map((x) => x < 0);
        if (inside.every(Boolean) || !inside.some(Boolean)) continue;
        const sum: Vec3 = [0, 0, 0];
        let n = 0;
        for (const [a, b] of edges) {
          if (inside[a] === inside[b]) continue;
          const t = v[a]! / (v[a]! - v[b]!);
          for (let x = 0; x < 3; x++)
            sum[x]! += corner[a]![x]! + (corner[b]![x]! - corner[a]![x]!) * t;
          n++;
        }
        const p: Vec3 = [
          min[0] + (i + sum[0] / n) * cell,
          min[1] + (j + sum[1] / n) * cell,
          min[2] + (k + sum[2] / n) * cell,
        ];
        if (!keep(p)) continue;
        vertexOf[id(i, j, k)] = positions.length / 3;
        positions.push(...p);
      }
    }
  }
  const indices: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) indices.push(a, c, b, a, d, c);
    else indices.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const v0 = field[id(i, j, k)]! < 0;
        // The edge along x from (i, j, k), shared by the cells around it in y and z.
        if (i < nx - 1 && v0 !== field[id(i + 1, j, k)]! < 0) {
          quad(
            vertexOf[id(i, j - 1, k - 1)]!,
            vertexOf[id(i, j, k - 1)]!,
            vertexOf[id(i, j, k)]!,
            vertexOf[id(i, j - 1, k)]!,
            !v0,
          );
        }
        if (j < ny - 1 && v0 !== field[id(i, j + 1, k)]! < 0) {
          quad(
            vertexOf[id(i - 1, j, k - 1)]!,
            vertexOf[id(i - 1, j, k)]!,
            vertexOf[id(i, j, k)]!,
            vertexOf[id(i, j, k - 1)]!,
            !v0,
          );
        }
        if (k < nz - 1 && v0 !== field[id(i, j, k + 1)]! < 0) {
          quad(
            vertexOf[id(i - 1, j - 1, k)]!,
            vertexOf[id(i, j - 1, k)]!,
            vertexOf[id(i, j, k)]!,
            vertexOf[id(i - 1, j, k)]!,
            !v0,
          );
        }
      }
    }
  }
  // Make every triangle face out: against the field's gradient is inward.
  const P = Float32Array.from(positions);
  const I = Uint32Array.from(indices);
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [at(P, I[t]!), at(P, I[t + 1]!), at(P, I[t + 2]!)];
    const n = cross(sub(b, a), sub(c, a));
    const centroid = scale(add(a, add(b, c)), 1 / 3);
    if (dot(n, fieldNormal(field, grid, centroid)) < 0) {
      const tmp = I[t + 1]!;
      I[t + 1] = I[t + 2]!;
      I[t + 2] = tmp;
    }
  }
  return { positions: P, indices: I };
}

/** A source skin: positions with four joints and weights per vertex, in head space. */
export interface SkinSource {
  positions: Float32Array;
  joints: Uint16Array;
  weights: Float32Array;
}

/**
 * Skin weights for new vertices from the `k` nearest source vertices, blended by inverse
 * distance and cut back to the four strongest joints (so weights still sum to one).
 */
export function transferSkin(
  positions: Float32Array,
  source: SkinSource,
  k = 4,
): { joints: Uint16Array; weights: Float32Array } {
  const n = positions.length / 3;
  const m = source.positions.length / 3;
  const joints = new Uint16Array(n * 4);
  const weights = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    const p = at(positions, v);
    const best: { d: number; i: number }[] = [];
    for (let s = 0; s < m; s++) {
      const d = len(sub(p, at(source.positions, s)));
      if (best.length < k || d < best[best.length - 1]!.d) {
        best.push({ d, i: s });
        best.sort((a, b) => a.d - b.d);
        if (best.length > k) best.pop();
      }
    }
    const mix = new Map<number, number>();
    for (const { d, i } of best) {
      const w = 1 / (d + 1e-9) ** 2;
      for (let c = 0; c < 4; c++) {
        const wt = source.weights[i * 4 + c]!;
        if (wt <= 0) continue;
        const j = source.joints[i * 4 + c]!;
        mix.set(j, (mix.get(j) ?? 0) + wt * w);
      }
    }
    const top = [...mix].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = top.reduce((s, [, w]) => s + w, 0) || 1;
    top.forEach(([j, w], c) => {
      joints[v * 4 + c] = j;
      weights[v * 4 + c] = w / total;
    });
  }
  return { joints, weights };
}

/** For each triangle of `soup`, the group of the nearest source triangle (by centroid). */
export function nearestGroups(soup: Soup, source: Soup, groups: Uint16Array): Uint16Array {
  const centroids = (s: Soup) => {
    const out: Vec3[] = [];
    for (let t = 0; t < s.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => at(s.positions, s.indices[t + k]!));
      out.push(scale(add(a!, add(b!, c!)), 1 / 3));
    }
    return out;
  };
  const src = centroids(source);
  return Uint16Array.from(
    centroids(soup).map((c) => {
      let best = 0;
      let bestD = Infinity;
      src.forEach((s, i) => {
        const d = len(sub(c, s));
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      return groups[best]!;
    }),
  );
}

/** A textured piece in head space (positions, normals, uvs, and optionally a second uv set). */
export interface FacePart extends Piece {
  uvs: Float32Array;
  uvs1?: Float32Array;
}

/**
 * An eyeball: a UV sphere looking down +z, with planar front-view coordinates, so the centre of
 * `eye.png` (the pupil) faces forward. Only the front `keep` of its `rings` are built: the back
 * of the eye sits inside the head, where nobody sees it.
 */
export function eyeball(
  center: Vec3,
  radius: number,
  segments = 12,
  rings = 8,
  keep = 5,
): FacePart {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let r = 0; r <= keep; r++) {
    // Polar angle from the front (+z) pole.
    const theta = (r / rings) * Math.PI;
    for (let s = 0; s <= segments; s++) {
      const phi = (s / segments) * Math.PI * 2;
      const n: Vec3 = [
        Math.sin(theta) * Math.cos(phi),
        Math.sin(theta) * Math.sin(phi),
        Math.cos(theta),
      ];
      positions.push(...add(center, scale(n, radius)));
      normals.push(...n);
      uvs.push(0.5 + n[0] * 0.5, 0.5 - n[1] * 0.5);
    }
  }
  const indices: number[] = [];
  const row = segments + 1;
  for (let r = 0; r < keep; r++) {
    for (let s = 0; s < segments; s++) {
      const a = r * row + s;
      const b = a + row;
      if (r > 0) indices.push(a, b, a + 1);
      if (r < rings - 1) indices.push(a + 1, b, b + 1);
    }
  }
  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    uvs: Float32Array.from(uvs),
    indices: Uint32Array.from(indices),
  };
}

/**
 * A brow card: a ribbon through `path` (inner end first), lying on the head surface `lift` out,
 * as wide as `width(t)` across, with a centre row so it can feather. Coordinates: u across the
 * ribbon (`across` of the hair texture's width: a few dozen strands), v along it (`repeat` of
 * its height), so strands run along the brow. The second set holds the shell layer: `layer` on
 * the centre line, rising to `edgeLayer` at the edges and ends, so fewer strands survive there
 * and the brow thins out softly instead of ending in a hard edge.
 */
export function browCard(
  field: Float32Array,
  grid: Grid,
  path: readonly Vec3[],
  width: (t: number) => number,
  lift: number,
  { repeat = 0.3, across: uSpan = 0.08, layer = 0.2, edgeLayer = 0.7 } = {},
): FacePart {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const uvs1: number[] = [];
  const pts = path.map((p) => projectToSurface(field, grid, p, lift));
  pts.forEach((p, i) => {
    const t = i / (pts.length - 1);
    const along = norm(sub(pts[Math.min(pts.length - 1, i + 1)]!, pts[Math.max(0, i - 1)]!));
    const n = fieldNormal(field, grid, p);
    const across = norm(cross(n, along));
    const w = width(t) / 2;
    // Thinner toward both ends (most at the tail).
    const end = Math.max(Math.min(1, t * 5), 0) * Math.min(1, (1 - t) * 2.5);
    const centre = layer + (edgeLayer - layer) * (1 - end);
    for (const side of [-1, 0, 1]) {
      // Each vertex sits on the surface too, so the card hugs the brow ridge.
      const q = projectToSurface(field, grid, add(p, scale(across, side * w)), lift);
      positions.push(...q);
      normals.push(...fieldNormal(field, grid, q));
      uvs.push(((side + 1) / 2) * uSpan, t * repeat);
      uvs1.push(side === 0 ? centre : edgeLayer, 0);
    }
  });
  const indices: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < 2; k++) {
      const a = i * 3 + k;
      indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
    }
  }
  // Face the same way as the surface.
  const P = Float32Array.from(positions);
  const I = Uint32Array.from(indices);
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [at(P, I[t]!), at(P, I[t + 1]!), at(P, I[t + 2]!)];
    if (dot(cross(sub(b, a), sub(c, a)), at(normals, I[t]!)) < 0) {
      const tmp = I[t + 1]!;
      I[t + 1] = I[t + 2]!;
      I[t + 2] = tmp;
    }
  }
  return {
    positions: P,
    normals: Float32Array.from(normals),
    uvs: Float32Array.from(uvs),
    uvs1: Float32Array.from(uvs1),
    indices: I,
  };
}

/** Tuning for one head (agent's choice, tuned on the portrait sheet). */
export interface SculptOptions {
  /** Grid cells across the skull's depth. */
  resolution: number;
  /** Blur radius (Gaussian sigma), in cells. */
  blur: number;
  /** Triangles for the head skin after reduction. */
  triangles: number;
  /** Eyeball radius, as a fraction of the painted eye's width. */
  eyeRadius: number;
  /** Socket size over the eyeball radius, across (x) and up (y). */
  socket: [number, number];
  /** How far the eyeball's front stands ahead of the painted eye (fraction of its radius). */
  eyeForward: number;
  /** Width of the socket rim's rounding, over the eyeball radius. */
  socketSoftness: number;
}

export const DEFAULT_SCULPT: SculptOptions = {
  resolution: 100,
  blur: 2.4,
  triangles: 1800,
  eyeRadius: 0.48,
  socket: [1.3, 0.8],
  eyeForward: -0.4,
  socketSoftness: 0.5,
};

/** The materials of a head, by role, after renaming. */
export interface HeadMaterials {
  skin: readonly string[];
  eye: string;
  brow: string;
}

function mat4Invert(m: readonly number[]): number[] {
  // Column-major 4x4 inverse (affine: rotation/scale + translation).
  const [a, b, c, , d, e, f, , g, h, i, , tx, ty, tz] = m as number[];
  const A = e! * i! - f! * h!;
  const B = -(d! * i! - f! * g!);
  const C = d! * h! - e! * g!;
  const det = a! * A + b! * B + c! * C;
  const inv = 1 / det;
  const r = [
    A * inv,
    -(b! * i! - c! * h!) * inv,
    (b! * f! - c! * e!) * inv,
    B * inv,
    (a! * i! - c! * g!) * inv,
    -(a! * f! - c! * d!) * inv,
    C * inv,
    -(a! * h! - b! * g!) * inv,
    (a! * e! - b! * d!) * inv,
  ];
  const t = [
    -(r[0]! * tx! + r[3]! * ty! + r[6]! * tz!),
    -(r[1]! * tx! + r[4]! * ty! + r[7]! * tz!),
    -(r[2]! * tx! + r[5]! * ty! + r[8]! * tz!),
  ];
  return [r[0]!, r[1]!, r[2]!, 0, r[3]!, r[4]!, r[5]!, 0, r[6]!, r[7]!, r[8]!, 0, ...t, 1];
}

const applyPoint = (m: readonly number[], p: Vec3): Vec3 => [
  m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!,
  m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!,
  m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!,
];
/** Normals by the inverse transpose; for `toMesh = inverse(ibm)` that is ibm's transpose. */
const applyNormal = (ibm: readonly number[], n: Vec3): Vec3 =>
  norm([
    ibm[0]! * n[0] + ibm[1]! * n[1] + ibm[2]! * n[2],
    ibm[4]! * n[0] + ibm[5]! * n[1] + ibm[6]! * n[2],
    ibm[8]! * n[0] + ibm[9]! * n[1] + ibm[10]! * n[2],
  ]);

function readAttr(
  prim: ReturnType<NonNullable<ReturnType<Node['getMesh']>>['listPrimitives']>[number],
  name: string,
  size: number,
): Float32Array {
  const acc = prim.getAttribute(name);
  if (!acc) throw new Error(`Head primitive without ${name}`);
  const out = new Float32Array(acc.getCount() * size);
  const el: number[] = [];
  for (let i = 0; i < acc.getCount(); i++) out.set(acc.getElement(i, el).slice(0, size), i * size);
  return out;
}

export interface SculptReport {
  before: number;
  skin: number;
  eyes: number;
  brows: number;
}

/**
 * Replace a skinned head mesh's skin, eyes and brows with the sculpted head (see the module
 * comment). `extra` are skin surfaces to join in head space (a scalp graft).
 */
export async function sculptHead(
  doc: Document,
  node: Node,
  materials: HeadMaterials,
  extra: readonly Piece[] = [],
  opts: SculptOptions = DEFAULT_SCULPT,
  /** Source skin to leave out of the field (head space), where a graft gives the shape. */
  replaced: (centroid: Vec3) => boolean = () => false,
): Promise<SculptReport> {
  const mesh = node.getMesh()!;
  const skin = node.getSkin()!;
  const ibm = inverseBindOf(node, HEAD_BONE);
  const toMesh = mat4Invert(ibm);
  const headJoint = skin.listJoints().findIndex((j) => j.getName() === HEAD_BONE);
  const prims = mesh.listPrimitives();
  const byName = (name: string) => prims.filter((p) => p.getMaterial()?.getName() === name);
  const toHead = (positions: Float32Array) => {
    const out = new Float32Array(positions.length);
    for (let i = 0; i < out.length / 3; i++) out.set(applyPoint(ibm, at(positions, i)), i * 3);
    return out;
  };

  // The source skin, in head space, with its groups, joints and weights.
  const srcPositions: number[] = [];
  const srcIndices: number[] = [];
  const srcGroups: number[] = [];
  const srcJoints: number[] = [];
  const srcWeights: number[] = [];
  const skinMaterials: Material[] = [];
  let before = 0;
  for (const prim of prims) {
    const name = prim.getMaterial()?.getName() ?? '';
    const group = materials.skin.indexOf(name);
    before += (prim.getIndices()?.getCount() ?? 0) / 3;
    if (group < 0) continue;
    skinMaterials[group] = prim.getMaterial()!;
    const base = srcPositions.length / 3;
    srcPositions.push(...toHead(readAttr(prim, 'POSITION', 3)));
    srcJoints.push(...readAttr(prim, 'JOINTS_0', 4));
    srcWeights.push(...readAttr(prim, 'WEIGHTS_0', 4));
    const idx = prim.getIndices()!.getArray() as ArrayLike<number>;
    for (let i = 0; i < idx.length; i++) srcIndices.push(idx[i]! + base);
    for (let t = 0; t < idx.length / 3; t++) srcGroups.push(group);
  }
  const source: Soup = {
    positions: Float32Array.from(srcPositions),
    indices: Uint32Array.from(srcIndices),
  };
  const sourceSkin: SkinSource = {
    positions: source.positions,
    joints: Uint16Array.from(srcJoints),
    weights: Float32Array.from(srcWeights),
  };

  // The painted eyes and brows, split into left and right.
  const sides = (name: string) => {
    const pts: Vec3[] = [];
    for (const prim of byName(name)) {
      const p = toHead(readAttr(prim, 'POSITION', 3));
      for (let i = 0; i < p.length / 3; i++) pts.push(at(p, i));
    }
    if (pts.length === 0) throw new Error(`${node.getName()} has no ${name}`);
    return [pts.filter((p) => p[0] < 0), pts.filter((p) => p[0] >= 0)];
  };
  const eyes = sides(materials.eye).map((pts) => {
    const lo = [0, 1, 2].map((a) => Math.min(...pts.map((p) => p[a]!)));
    const hi = [0, 1, 2].map((a) => Math.max(...pts.map((p) => p[a]!)));
    const r = (hi[0]! - lo[0]!) * opts.eyeRadius;
    const center: Vec3 = [
      (lo[0]! + hi[0]!) / 2,
      (lo[1]! + hi[1]!) / 2,
      hi[2]! + r * opts.eyeForward - r,
    ];
    return { center, r };
  });

  // The field: every skin surface, joined, with the eye sockets carved out.
  const kept: number[] = [];
  for (let t = 0; t < source.indices.length; t += 3) {
    const tri = [0, 1, 2].map((k) => at(source.positions, source.indices[t + k]!));
    if (!replaced(scale(add(tri[0]!, add(tri[1]!, tri[2]!)), 1 / 3))) {
      kept.push(source.indices[t]!, source.indices[t + 1]!, source.indices[t + 2]!);
    }
  }
  const all = [{ positions: source.positions, indices: Uint32Array.from(kept) }, ...extra];
  const depth = (() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 2; i < source.positions.length; i += 3) {
      lo = Math.min(lo, source.positions[i]!);
      hi = Math.max(hi, source.positions[i]!);
    }
    return hi - lo;
  })();
  const cell = depth / opts.resolution;
  const band = (Math.ceil(opts.blur * 3) + 3) * cell;
  const grid = gridAround(
    Float32Array.from(all.flatMap((s) => Array.from(s.positions))),
    cell,
    Math.ceil(band / cell) + 2,
  );
  const field = unionFields(all.map((s) => signedField(s, grid, band)));
  let neckY = Infinity;
  for (let i = 1; i < source.positions.length; i += 3)
    neckY = Math.min(neckY, source.positions[i]!);
  const cutJ = Math.floor((neckY - grid.min[1]) / cell);
  fillUnknown(field, grid, band, (j) => j <= cutJ);
  blurField(field, grid, opts.blur);
  // Sockets after the blur, with a soft rim: crisp lids that still read as skin.
  const [nx, ny, nz] = grid.dims;
  for (const { center, r } of eyes) {
    const radii: Vec3 = [r * opts.socket[0], r * opts.socket[1], r * opts.socket[0]];
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const p: Vec3 = [grid.min[0] + i * cell, grid.min[1] + j * cell, grid.min[2] + k * cell];
          const q = sub(p, center);
          const e =
            (len([q[0] / radii[0], q[1] / radii[1], q[2] / radii[2]]) - 1) * Math.min(...radii);
          const idx = i + nx * (j + ny * k);
          field[idx] = smoothMax(field[idx]!, -e, r * opts.socketSoftness);
        }
      }
    }
  }

  // Re-mesh, relax, carry skin and groups over, reduce, shade.
  const nets = surfaceNets(field, grid, (p) => p[1] > neckY - cell * 4);
  const welded = taubin(
    {
      positions: nets.positions,
      indices: nets.indices,
      groups: new Uint16Array(nets.indices.length / 3),
    },
    4,
  );
  const groups = nearestGroups(welded, source, Uint16Array.from(srcGroups));
  const skinned = transferSkin(welded.positions, sourceSkin);
  const reduced = await decimate(
    { ...welded, groups, joints: skinned.joints, weights: skinned.weights },
    opts.triangles,
    0.02,
  );
  const shaded = autoSmooth(reduced, 80);
  // Shade with the blurred field's own gradient: the full-resolution form, so the decimated
  // mesh's broad facets don't show at close range. Where the two disagree a lot (thin parts such
  // as the ears' rims, where the blur rounded the field off), the mesh's own normal stays.
  for (let v = 0; v < shaded.normals.length / 3; v++) {
    const own = at(shaded.normals, v);
    const n = fieldNormal(field, grid, at(shaded.positions, v));
    if (dot(own, n) > 0.6) shaded.normals.set(n, v * 3);
  }

  // Eyes and brows.
  const eyeParts = eyes.map(({ center, r }) => eyeball(center, r));
  const browParts = sides(materials.brow).map((pts) => {
    const inner = pts[0]![0] < 0 ? Math.max : Math.min;
    const xs = pts.map((p) => p[0]);
    const xInner = inner(...xs);
    const xOuter = (inner === Math.max ? Math.min : Math.max)(...xs);
    const span = xOuter - xInner;
    const samples = 9;
    const path: Vec3[] = [];
    const widths: number[] = [];
    for (let s = 0; s < samples; s++) {
      const x = xInner + (span * s) / (samples - 1);
      const near = pts.filter((p) => Math.abs(p[0] - x) <= Math.abs(span) / (samples - 1));
      const use = near.length ? near : pts;
      const mean = (a: number) => use.reduce((sum, p) => sum + p[a]!, 0) / use.length;
      path.push([x, mean(1), mean(2)]);
      widths.push(Math.max(...use.map((p) => p[1])) - Math.min(...use.map((p) => p[1])));
    }
    const widthAt = (t: number) => {
      const f = t * (samples - 1);
      const i = Math.min(samples - 2, Math.floor(f));
      return widths[i]! + (widths[i + 1]! - widths[i]!) * (f - i);
    };
    // Fuller at the inner end, tapering out (agent's choice).
    return browCard(
      field,
      grid,
      path,
      (t) => widthAt(t) * (1 - 0.45 * t) * Math.min(1, 0.45 + t * 4),
      cell * 0.35,
    );
  });

  // Write the new primitives in mesh space.
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const acc = (
    type: 'VEC2' | 'VEC3' | 'VEC4' | 'SCALAR',
    array: Float32Array | Uint16Array | Uint32Array,
  ) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const meshSpace = (positions: Float32Array, normals: Float32Array) => {
    const p = new Float32Array(positions.length);
    const n = new Float32Array(normals.length);
    for (let i = 0; i < p.length / 3; i++) {
      p.set(applyPoint(toMesh, at(positions, i)), i * 3);
      n.set(applyNormal(ibm, at(normals, i)), i * 3);
    }
    return { p, n };
  };
  const rigid = (count: number) => {
    const joints = new Uint16Array(count * 4);
    const weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      joints[i * 4] = headJoint;
      weights[i * 4] = 1;
    }
    return { joints, weights };
  };
  const eyeMaterial = byName(materials.eye)[0]!.getMaterial()!;
  const browMaterial = byName(materials.brow)[0]!.getMaterial()!;
  for (const prim of prims) prim.dispose();

  let skinTriangles = 0;
  skinMaterials.forEach((material, g) => {
    const part = groupOf(shaded, g);
    if (part.indices.length === 0) return;
    skinTriangles += part.indices.length / 3;
    const { p, n } = meshSpace(part.positions, part.normals);
    mesh.addPrimitive(
      doc
        .createPrimitive()
        .setAttribute('POSITION', acc('VEC3', p))
        .setAttribute('NORMAL', acc('VEC3', n))
        .setAttribute('JOINTS_0', acc('VEC4', part.joints!))
        .setAttribute('WEIGHTS_0', acc('VEC4', part.weights!))
        .setIndices(acc('SCALAR', part.indices))
        .setMaterial(material),
    );
  });
  const addPart = (parts: FacePart[], material: Material) => {
    let triangles = 0;
    for (const part of parts) {
      const { p, n } = meshSpace(part.positions, part.normals);
      const { joints, weights } = rigid(p.length / 3);
      const prim = doc
        .createPrimitive()
        .setAttribute('POSITION', acc('VEC3', p))
        .setAttribute('NORMAL', acc('VEC3', n))
        .setAttribute('TEXCOORD_0', acc('VEC2', part.uvs))
        .setAttribute('JOINTS_0', acc('VEC4', joints))
        .setAttribute('WEIGHTS_0', acc('VEC4', weights))
        .setIndices(acc('SCALAR', part.indices))
        .setMaterial(material);
      if (part.uvs1) prim.setAttribute('TEXCOORD_1', acc('VEC2', part.uvs1));
      mesh.addPrimitive(prim);
      triangles += part.indices.length / 3;
    }
    return triangles;
  };
  return {
    before,
    skin: skinTriangles,
    eyes: addPart(eyeParts, eyeMaterial),
    brows: addPart(browParts, browMaterial),
  };
}
