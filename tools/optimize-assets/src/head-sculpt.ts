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
import { applyWarps, type FaceSpec } from './mh-head';
import { decimate, type PnMesh, pnTessellate, type Vec3, vertexNormals, weld } from './smooth-mesh';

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

/** A surface to lay cards on: a projection onto it, and its outward normal near it. */
export interface Surface {
  project(p: Vec3, offset?: number): Vec3;
  normal(p: Vec3): Vec3;
}

/** A field's zero level as a `Surface`. */
export const fieldSurface = (field: Float32Array, grid: Grid): Surface => ({
  project: (p, offset = 0) => projectToSurface(field, grid, p, offset),
  normal: (p) => fieldNormal(field, grid, p),
});

/**
 * A triangle mesh as a `Surface`: the closest point (brute force, for the few dozen vertices of
 * a card) and the vertex normals blended across the closest triangle.
 */
export function meshSurface(
  positions: Float32Array,
  indices: Uint32Array,
  normals: Float32Array,
): Surface {
  const closest = (p: Vec3) => {
    let best = { d: Infinity, q: p, t: 0 };
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => at(positions, indices[t + k]!)) as [Vec3, Vec3, Vec3];
      const [q] = closestOnTriangle(p, a, b, c);
      const d = len(sub(p, q));
      if (d < best.d) best = { d, q, t };
    }
    return best;
  };
  const normalAt = (q: Vec3, t: number): Vec3 => {
    const [a, b, c] = [0, 1, 2].map((k) => at(positions, indices[t + k]!)) as [Vec3, Vec3, Vec3];
    const area = (x: Vec3, y: Vec3, z: Vec3) => len(cross(sub(y, x), sub(z, x)));
    const total = area(a, b, c) || 1;
    const w = [area(q, b, c), area(a, q, c), area(a, b, q)].map((x) => x / total);
    return norm(
      [0, 1, 2].reduce<Vec3>(
        (s, k) => add(s, scale(at(normals, indices[t + k]!), w[k]!)),
        [0, 0, 0],
      ),
    );
  };
  return {
    project(p, offset = 0) {
      const { q, t } = closest(p);
      return add(q, scale(normalAt(q, t), offset));
    },
    normal(p) {
      const { q, t } = closest(p);
      return normalAt(q, t);
    },
  };
}

/** `count` points along a Catmull-Rom spline through `points` (ends included). */
export function catmullRom(points: readonly Vec3[], count: number): Vec3[] {
  const p = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))]!;
  const out: Vec3[] = [];
  for (let k = 0; k < count; k++) {
    const f = (k / (count - 1)) * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(f));
    const t = f - i;
    const [p0, p1, p2, p3] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    out.push(
      [0, 1, 2].map(
        (a) =>
          0.5 *
          (2 * p1[a]! +
            (p2[a]! - p0[a]!) * t +
            (2 * p0[a]! - 5 * p1[a]! + 4 * p2[a]! - p3[a]!) * t * t +
            (3 * p1[a]! - p0[a]! - 3 * p2[a]! + p3[a]!) * t * t * t),
      ) as Vec3,
    );
  }
  return out;
}

/** Rows across a brow card: edge, half, centre, half, edge. */
const BROW_ROWS = [-1, -0.5, 0, 0.5, 1] as const;

/**
 * A brow card: a ribbon through `path` (inner end first), lying on `surface` `lift` out, as wide
 * as `width(t)` across, with five rows so it can fade out softly. Coordinates: u across the
 * ribbon (`across` of the hair texture's width: a few dozen strands), v along it (`repeat` of
 * its height), so strands run along the brow. The second set holds a feather value: `layer` on
 * the centre line, rising to `edgeLayer` at the edges and ends. The brow material fades with it
 * (and with the strands), so the brow is dense in the middle and feathers out at its edges and
 * tail instead of ending in a hard outline.
 */
export function browCard(
  surface: Surface,
  path: readonly Vec3[],
  width: (t: number) => number,
  lift: number,
  { repeat = 0.3, across: uSpan = 0.3, layer = 0.1, edgeLayer = 1 } = {},
): FacePart {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const uvs1: number[] = [];
  const pts = path.map((p) => surface.project(p, lift));
  pts.forEach((p, i) => {
    const t = i / (pts.length - 1);
    const along = norm(sub(pts[Math.min(pts.length - 1, i + 1)]!, pts[Math.max(0, i - 1)]!));
    const n = surface.normal(p);
    const across = norm(cross(n, along));
    const w = width(t) / 2;
    // Thinner toward both ends (most at the tail).
    const end = Math.max(Math.min(1, t * 5), 0) * Math.min(1, (1 - t) * 2.5);
    const centre = layer + (edgeLayer - layer) * (1 - end);
    for (const side of BROW_ROWS) {
      // Each vertex sits on the surface too, so the card hugs the brow ridge.
      const q = surface.project(add(p, scale(across, side * w)), lift);
      positions.push(...q);
      normals.push(...surface.normal(q));
      uvs.push(((side + 1) / 2) * uSpan, t * repeat);
      uvs1.push(centre + (edgeLayer - centre) * Math.abs(side), 0);
    }
  });
  const rows = BROW_ROWS.length;
  const indices: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < rows - 1; k++) {
      const a = i * rows + k;
      indices.push(a, a + rows, a + 1, a + 1, a + rows, a + rows + 1);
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

/** Vertex neighbours of a triangle mesh. */
/**
 * Where the neck is relaxed, in base-head height (below the jaw, down the extruded collar), and
 * how hard (agent's choice, issue #151).
 */
export const NECK_RELAX = { from: 6.0, to: 6.22, iterations: 16 };

/**
 * Relax the fitted neck (issue #151): fitting it to the blurred field left shallow vertical
 * ridges that caught firelight as hard creases. Taubin smoothing (a shrink step, then an inflate
 * step) evens them out without thinning the neck; the weight fades out under the jaw, so the
 * face is untouched. `rest` holds the base-head positions that place the band.
 */
export function relaxNeck(
  positions: Float32Array,
  indices: Uint32Array,
  rest: Float32Array,
  opts: { from: number; to: number; iterations: number } = NECK_RELAX,
): void {
  const n = positions.length / 3;
  const weight = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = Math.min(1, Math.max(0, (rest[i * 3 + 1]! - opts.from) / (opts.to - opts.from)));
    weight[i] = 1 - t * t * (3 - 2 * t);
  }
  taubinMasked(positions, indices, weight, opts.iterations);
}

/**
 * Taubin smoothing (a shrink step, then an inflate step, so the mesh keeps its size) of the
 * vertices where `weight` (0..1) is above zero, in place.
 */
export function taubinMasked(
  positions: Float32Array,
  indices: Uint32Array,
  weight: Float32Array,
  iterations: number,
): void {
  const n = positions.length / 3;
  const neighbours = neighboursOf(n, indices);
  const step = (factor: number) => {
    const next = Float32Array.from(positions);
    for (let i = 0; i < n; i++) {
      const ns = neighbours[i]!;
      if (weight[i]! === 0 || ns.length === 0) continue;
      for (let a = 0; a < 3; a++) {
        let avg = 0;
        for (const j of ns) avg += positions[j * 3 + a]!;
        avg /= ns.length;
        next[i * 3 + a] =
          positions[i * 3 + a]! + factor * weight[i]! * (avg - positions[i * 3 + a]!);
      }
    }
    positions.set(next);
  };
  for (let it = 0; it < iterations; it++) {
    step(0.5);
    step(-0.53);
  }
}

function neighboursOf(count: number, indices: Uint32Array): number[][] {
  const sets = Array.from({ length: count }, () => new Set<number>());
  for (let t = 0; t < indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = indices[t + k]!;
      const b = indices[t + ((k + 1) % 3)]!;
      sets[a]!.add(b);
      sets[b]!.add(a);
    }
  }
  return sets.map((s) => [...s]);
}

/**
 * Normalized Laplacian smoothing of a weighted vector field over a mesh: `values` (3 per vertex)
 * count with `weights`, and spread `iterations` rings. Where the weights are near zero the
 * result is filled in from around them; `floor` keeps it there from growing when only a little
 * weight reaches it (0 lets it grow to the full value).
 */
export function smoothWeighted(
  values: Float32Array,
  weights: Float32Array,
  neighbours: readonly number[][],
  iterations: number,
  floor = 0,
): Float32Array {
  const n = weights.length;
  let wv = new Float32Array(n * 3);
  let w = Float32Array.from(weights);
  for (let i = 0; i < n; i++)
    for (let a = 0; a < 3; a++) wv[i * 3 + a] = values[i * 3 + a]! * w[i]!;
  for (let it = 0; it < iterations; it++) {
    const nwv = new Float32Array(n * 3);
    const nw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const ns = neighbours[i]!;
      let sw = w[i]!;
      const s: Vec3 = [wv[i * 3]!, wv[i * 3 + 1]!, wv[i * 3 + 2]!];
      for (const j of ns) {
        sw += w[j]!;
        for (let a = 0; a < 3; a++) s[a] = s[a]! + wv[j * 3 + a]!;
      }
      const k = 1 / (ns.length + 1);
      nw[i] = sw * k;
      for (let a = 0; a < 3; a++) nwv[i * 3 + a] = s[a]! * k;
    }
    wv = nwv;
    w = nw;
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const d = Math.max(w[i]!, floor, 1e-9);
    for (let a = 0; a < 3; a++) out[i * 3 + a] = wv[i * 3 + a]! / d;
  }
  return out;
}

/** Where a source head is, in Head-bone space: what the base head's frame is fitted to. */
export interface HeadFrame {
  /** Centre of the two eyes (x, y) at their front (z). */
  eyes: Vec3;
  /** Half the width across the ears. */
  halfWidth: number;
  /** Top of the crown. */
  top: number;
  /** Back of the skull. */
  back: number;
}

/**
 * The frame of a head mesh in its own units, given its eye line. Width and back are measured
 * over the upper head only (above half the eye-to-crown height below the eyes), so a neck or
 * shoulders never count.
 */
export function frameOf(positions: Float32Array, eyes: Vec3): HeadFrame {
  let top = -Infinity;
  for (let i = 1; i < positions.length; i += 3) top = Math.max(top, positions[i]!);
  const above = eyes[1] - 0.5 * (top - eyes[1]);
  let halfWidth = 0;
  let back = Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    if (positions[i + 1]! < above) continue;
    halfWidth = Math.max(halfWidth, Math.abs(positions[i]!));
    back = Math.min(back, positions[i + 2]!);
  }
  return { eyes, halfWidth, top, back };
}

/**
 * Per-axis scale from one frame to another: across the ears, eyes to crown, and eyes' front to
 * the back of the skull. `stiffness` (0..1) pulls the three toward their geometric mean, so the
 * face is not squashed to fit a box; the displacement fit takes care of the rest.
 */
export function frameScale(from: HeadFrame, to: HeadFrame, stiffness: number): Vec3 {
  const s: Vec3 = [
    to.halfWidth / from.halfWidth,
    (to.top - to.eyes[1]) / (from.top - from.eyes[1]),
    (to.eyes[2] - to.back) / (from.eyes[2] - from.back),
  ];
  const mean = Math.cbrt(s[0] * s[1] * s[2]);
  return s.map((v) => mean * (v / mean) ** (1 - stiffness)) as Vec3;
}

/** Tuning for the face fit (agent's choice, tuned on the portrait sheet). */
export interface SculptOptions {
  /** Grid cells across the skull's depth (the source head's field). */
  resolution: number;
  /** Blur radius of the source field (Gaussian sigma, in cells): what the fit aims for. */
  blur: number;
  /** Triangles for the head skin after reduction. */
  triangles: number;
  /** Taubin iterations over the fitted head outside `keepDetail` (its outline's own kinks). */
  relax: number;
  /** After the reduction, split edges along which the surface turns more than this (degrees). */
  splitAngle: number;
  /** PN tessellation passes (see `tessellateHead`). */
  splitPasses: number;
  /** How far (relative to the head's extent) an edge's chord may stray from its curve. */
  splitTolerance: number;
  /** How much the base head's proportions resist the source box (0..1, see `frameScale`). */
  stiffness: number;
  /**
   * Smoothing rings for each displacement pass, coarse to fine. The first carries the face along
   * with its surroundings; later ones only refine where the fit applies (cranium, jaw, neck).
   */
  passes: readonly number[];
}

export const DEFAULT_SCULPT: SculptOptions = {
  resolution: 100,
  blur: 2.4,
  triangles: 2500,
  relax: 8,
  splitAngle: 4,
  splitPasses: 3,
  splitTolerance: 0.0018,
  stiffness: 0.5,
  passes: [300, 60, 25],
};

/** The used vertices of an indexed mesh, renumbered, with their normals and attributes. */
export function compactMesh(
  indices: Uint32Array,
  groups: Uint16Array,
  positions: Float32Array,
  normals: Float32Array,
  carried: readonly Float32Array[],
): PnMesh {
  const remap = new Map<number, number>();
  const order: number[] = [];
  const out = new Uint32Array(indices.length);
  indices.forEach((v, i) => {
    let id = remap.get(v);
    if (id === undefined) {
      id = order.length;
      remap.set(v, id);
      order.push(v);
    }
    out[i] = id;
  });
  const pick = (src: Float32Array) => {
    const dst = new Float32Array(order.length * 3);
    order.forEach((v, i) => dst.set(src.subarray(v * 3, v * 3 + 3), i * 3));
    return dst;
  };
  return {
    positions: pick(positions),
    indices: out,
    groups: Uint16Array.from(groups),
    normals: pick(normals),
    carried: carried.map(pick),
  };
}

/**
 * Round off a reduced head's outline (issue #151): PN tessellation (`pnTessellate`) where the
 * surface curves, away from the detail that must keep its exact shape (`keepDetail`: eyelids,
 * lips, nose, ears). `carried[0]` holds the base-head positions the mask is defined on.
 */
export function tessellateHead(
  head: PnMesh,
  face: Pick<FaceSpec, 'keepDetail'>,
  opts: Pick<SculptOptions, 'splitAngle' | 'splitPasses' | 'splitTolerance'>,
): PnMesh {
  let extent = 0;
  for (let i = 0; i < head.positions.length; i++)
    extent = Math.max(extent, Math.abs(head.positions[i]!));
  return pnTessellate(
    head,
    opts.splitAngle,
    opts.splitPasses,
    extent * opts.splitTolerance,
    (a, b, mesh) =>
      face.keepDetail(at(mesh.carried[0]!, a)) < 0.5 &&
      face.keepDetail(at(mesh.carried[0]!, b)) < 0.5,
  );
}

/** A base head fitted into a source head (head space). */
export interface FittedHead {
  positions: Float32Array;
  indices: Uint32Array;
  /** Per vertex, the base head's own position (for masks defined on it). */
  basePositions: Float32Array;
  /** Eyeball centres and per-axis radii. */
  eyes: { center: Vec3; radii: Vec3 }[];
  /** A base-head point carried into head space the way the fit carried the mesh. */
  carry(p: Vec3): Vec3;
  /** The frame scale from base-head units to head space, per axis. */
  scale: Vec3;
}

/**
 * Fit a base head (`mh-head.ts`) into a source head's field:
 *
 * 1. Scale and place it by the two heads' frames (eyes, ears, crown, back of the skull).
 * 2. Move each vertex toward the field's zero level, but only through a smoothed displacement:
 *    the low-frequency shape (skull, jaw line, neck) comes from the source, while the lips,
 *    nose, eyelids and ears keep the base head's own detail. `fitWeight` (0..1, on the base
 *    head) says where the source's shape applies at all.
 * 3. Trim the neck below `neckBottom`.
 */
export function fitBaseHead(
  face: Pick<FaceSpec, 'head' | 'warps' | 'fitWeight'>,
  target: Surface,
  frame: HeadFrame,
  neckBottom: number,
  opts: SculptOptions,
): FittedHead {
  const { head: rest, warps, fitWeight } = face;
  // The stylized base head; its eyes scale with the warp around them.
  const base = {
    positions: new Float32Array(rest.positions.length),
    indices: rest.indices,
    eyes: rest.eyes.map(({ center, r }) => {
      const c = applyWarps(center, warps);
      const edge = applyWarps(add(center, [r, 0, 0]), warps);
      return { center: c, r: len(sub(edge, c)) };
    }),
  };
  for (let i = 0; i < rest.positions.length / 3; i++) {
    base.positions.set(applyWarps(at(rest.positions, i), warps), i * 3);
  }
  const [eye] = base.eyes;
  const baseFrame = frameOf(base.positions, [0, eye!.center[1], eye!.center[2] + eye!.r]);
  const s = frameScale(baseFrame, frame, opts.stiffness);
  const place = (p: Vec3): Vec3 =>
    [0, 1, 2].map((a) => (p[a]! - baseFrame.eyes[a]!) * s[a]! + frame.eyes[a]!) as Vec3;
  const n = base.positions.length / 3;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) pos.set(place(at(base.positions, i)), i * 3);
  const weights = new Float32Array(n);
  for (let i = 0; i < n; i++) weights[i] = fitWeight(at(rest.positions, i));
  const neighbours = neighboursOf(n, base.indices);
  const total = new Float32Array(n * 3);
  opts.passes.forEach((rings, pass) => {
    const d = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const p = at(pos, i);
      d.set(sub(target.project(p), p), i * 3);
    }
    const smooth = smoothWeighted(d, weights, neighbours, rings, pass === 0 ? 0 : 0.5);
    for (let i = 0; i < pos.length; i++) {
      pos[i] = pos[i]! + smooth[i]!;
      total[i] = total[i]! + smooth[i]!;
    }
  });
  // The displacement near a base-head point: inverse-distance blend of its nearest vertices.
  const displacement = (p: Vec3): Vec3 => {
    const best: { d: number; i: number }[] = [];
    for (let i = 0; i < n; i++) {
      const d = len(sub(p, at(base.positions, i)));
      if (best.length < 8 || d < best[best.length - 1]!.d) {
        best.push({ d, i });
        best.sort((a, b) => a.d - b.d);
        if (best.length > 8) best.pop();
      }
    }
    let sw = 0;
    let acc: Vec3 = [0, 0, 0];
    for (const { d, i } of best) {
      const w = 1 / (d + 1e-6) ** 2;
      sw += w;
      acc = add(acc, scale(at(total, i), w));
    }
    return scale(acc, 1 / sw);
  };
  const carry = (p: Vec3) => {
    const q = applyWarps(p, warps);
    return add(place(q), displacement(q));
  };
  // Trim the neck: keep triangles with any vertex above the cut.
  const kept: number[] = [];
  for (let t = 0; t < base.indices.length; t += 3) {
    const tri = [0, 1, 2].map((k) => base.indices[t + k]!);
    if (tri.some((v) => pos[v * 3 + 1]! > neckBottom)) kept.push(...tri);
  }
  const remap = new Map<number, number>();
  const order: number[] = [];
  const indices = Uint32Array.from(kept, (v) => {
    let id = remap.get(v);
    if (id === undefined) {
      id = order.length;
      remap.set(v, id);
      order.push(v);
    }
    return id;
  });
  const pick = (src: Float32Array) => {
    const out = new Float32Array(order.length * 3);
    order.forEach((v, i) => out.set(src.subarray(v * 3, v * 3 + 3), i * 3));
    return out;
  };
  return {
    positions: pick(pos),
    indices,
    basePositions: pick(rest.positions),
    eyes: rest.eyes.map(({ center }, i) => ({
      center: carry(center),
      radii: scale(s, base.eyes[i]!.r),
    })),
    carry,
    scale: s,
  };
}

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
  /**
   * Move a head-space point that sat `d` above the source head's skin to `d` above the new face
   * (at least a little above it): facial hair made for the source heads hugs the new lips and
   * jaw this way.
   */
  conform(p: Vec3): Vec3;
  /** The middle of the upper lip in head space (facial hair is placed from it). */
  upperLip: Vec3;
  /** The mouth in head space: centre of the lip line and half its width (stubble avoids it). */
  mouth: { center: Vec3; halfWidth: number };
}

/**
 * Replace a skinned head mesh's skin, eyes and brows with the base head (`face`) fitted onto it
 * (see the module comment). `extra` are skin surfaces to join the source field in head space
 * (a scalp graft, the body's neck).
 */
export async function sculptHead(
  doc: Document,
  node: Node,
  materials: HeadMaterials,
  face: FaceSpec,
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

  // The painted eyes place the base head's eyes.
  const painted: Vec3[] = [];
  for (const prim of byName(materials.eye)) {
    const p = toHead(readAttr(prim, 'POSITION', 3));
    for (let i = 0; i < p.length / 3; i++) painted.push(at(p, i));
  }
  if (painted.length === 0) throw new Error(`${node.getName()} has no ${materials.eye}`);
  const eyeLine: Vec3 = [
    0,
    painted.reduce((s, p) => s + p[1], 0) / painted.length,
    Math.max(...painted.map((p) => p[2])),
  ];

  // The source field: every skin surface, joined and blurred. This is the shape the base head
  // is fitted to (its skull, jaw line and neck), never meshed itself.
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

  // The head's frame: its skin and any graft (the women's crown), without the body's neck.
  const frameSkin = Float32Array.from([
    ...source.positions,
    ...extra.slice(0, -1).flatMap((s) => Array.from(s.positions)),
  ]);
  const fitted = fitBaseHead(
    face,
    fieldSurface(field, grid),
    frameOf(frameSkin, eyeLine),
    // Well into the body's collar, so the nape never shows a gap above the shirt.
    neckY - cell * 10,
    opts,
  );

  relaxNeck(fitted.positions, fitted.indices, fitted.basePositions, NECK_RELAX);
  // The base mesh's jaw, cheeks and cranium are polygons at close-up. Relax their own kinks
  // (masked Taubin smoothing, away from the eyelids, lips, nose and ears) before the reduction;
  // the reduced outline is then rounded off by PN tessellation (`tessellateHead`).
  const relax = new Float32Array(fitted.positions.length / 3);
  for (let i = 0; i < relax.length; i++) {
    relax[i] = 1 - face.keepDetail(at(fitted.basePositions, i));
  }
  taubinMasked(fitted.positions, fitted.indices, relax, opts.relax);

  // Groups from the source; reduce; shade with the full-resolution normals (the reduction keeps
  // a subset of the vertices, so each keeps its own fine normal). Then tessellate where the
  // surface curves (`pnTessellate`), so the reduced outline has no corners, and take skin
  // weights from the source for every vertex of the result.
  const groups = nearestGroups(fitted, source, Uint16Array.from(srcGroups));
  const fine = { positions: fitted.positions, indices: fitted.indices, groups };
  const fineNormals = vertexNormals(fine);
  const reduced = await decimate(fine, opts.triangles, 0.02);
  const head = tessellateHead(
    compactMesh(reduced.indices, reduced.groups, fitted.positions, fineNormals, [
      fitted.basePositions,
    ]),
    face,
    opts,
  );
  const normals = head.normals;
  const skinned = transferSkin(head.positions, sourceSkin);
  const tints = new Float32Array(head.positions.length);
  for (let i = 0; i < tints.length / 3; i++) {
    tints.set(face.tint(at(head.carried[0]!, i)), i * 3);
  }

  // Eyes: the base head's eye spheres, carried along and scaled like its sockets.
  const eyeParts = fitted.eyes.map(({ center, radii }) => {
    const unit = eyeball([0, 0, 0], 1);
    for (let i = 0; i < unit.positions.length / 3; i++) {
      const p = at(unit.positions, i);
      const nrm = at(unit.normals, i);
      unit.positions.set(add(center, [p[0] * radii[0], p[1] * radii[1], p[2] * radii[2]]), i * 3);
      unit.normals.set(norm([nrm[0] / radii[0], nrm[1] / radii[1], nrm[2] / radii[2]]), i * 3);
    }
    return unit;
  });

  // Brows: soft cards along the base head's brow ridge, on the reduced surface.
  const unit = Math.cbrt(fitted.scale[0] * fitted.scale[1] * fitted.scale[2]);
  const surface = meshSurface(head.positions, head.indices, normals);
  const browParts = [-1, 1].map((side) =>
    browCard(
      surface,
      catmullRom(face.brow, 12).map(([x, y, z]) => fitted.carry([x * side, y, z])),
      (t) => face.browWidth(t) * unit,
      face.head.eyes[0].r * unit * 0.04,
    ),
  );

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
    // This group's triangles, with only the vertices they use.
    const remap = new Map<number, number>();
    const order: number[] = [];
    const indices: number[] = [];
    for (let t = 0; t < head.groups.length; t++) {
      if (head.groups[t] !== g) continue;
      for (let k = 0; k < 3; k++) {
        const v = head.indices[t * 3 + k]!;
        let id = remap.get(v);
        if (id === undefined) {
          id = order.length;
          remap.set(v, id);
          order.push(v);
        }
        indices.push(id);
      }
    }
    if (indices.length === 0) return;
    skinTriangles += indices.length / 3;
    const pick = <T extends Float32Array | Uint16Array>(src: T, size: number): T => {
      const out = new (src.constructor as new (n: number) => T)(order.length * size);
      order.forEach((v, i) => out.set(src.subarray(v * size, v * size + size), i * size));
      return out;
    };
    const { p, n } = meshSpace(pick(head.positions, 3), pick(normals, 3));
    mesh.addPrimitive(
      doc
        .createPrimitive()
        .setAttribute('POSITION', acc('VEC3', p))
        .setAttribute('NORMAL', acc('VEC3', n))
        .setAttribute('COLOR_0', acc('VEC3', pick(tints, 3)))
        .setAttribute('JOINTS_0', acc('VEC4', pick(skinned.joints, 4)))
        .setAttribute('WEIGHTS_0', acc('VEC4', pick(skinned.weights, 4)))
        .setIndices(acc('SCALAR', Uint32Array.from(indices)))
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
    conform: (p) =>
      surface.project(p, Math.max(sampleField(field, grid, p), face.head.eyes[0].r * unit * 0.05)),
    upperLip: fitted.carry(face.upperLip),
    mouth: { center: fitted.carry(face.mouth.center), halfWidth: face.mouth.halfWidth * unit },
  };
}
