/**
 * Smooth organic forms for the player meshes (issue #151, visual quality bar point 4).
 *
 * The Quaternius sources are low-poly and flat-shaded: every triangle has its own vertices and
 * face normal, so heads, limbs and hair read as facets. This module turns such a mesh into a
 * smooth one without changing its skeleton, skin or layout:
 *
 * 1. **Weld** coincident vertices (across materials), so neighbouring triangles share them.
 * 2. **Refine** adaptively with curved point-normal (PN) edges: an edge whose end normals differ by
 *    more than a threshold is split at the midpoint of the cubic PN curve through its ends. The
 *    original vertices stay where they are (an interpolating scheme, so the mesh doesn't shrink
 *    and clothing layers keep their clearance), and flat areas stay coarse, which keeps the
 *    triangle count inside the art direction's budget. Skin weights at a new vertex are the
 *    average of the edge's two ends. A triangle with one, two or three split edges becomes two,
 *    three or four, so there are no cracks.
 * 3. **Auto-smooth** normals: area-weighted vertex normals, but faces meeting at a sharp angle (a
 *    shoe sole, a cuff) keep their crease.
 */

import { MeshoptSimplifier } from 'meshoptimizer';

export type Vec3 = [number, number, number];

/** An indexed triangle mesh with a group (material) per triangle and optional skinning. */
export interface RefineMesh {
  positions: Float32Array;
  indices: Uint32Array;
  /** Material group per triangle. */
  groups: Uint16Array;
  /** Four joint indices per vertex. */
  joints?: Uint16Array;
  /** Four weights per vertex. */
  weights?: Float32Array;
}

/** A refined mesh with shading normals (vertices split where a crease needs it). */
export interface ShadedMesh extends RefineMesh {
  normals: Float32Array;
}

export interface RefineOptions {
  /** Split an edge whose end normals differ by more than this (degrees). */
  splitAngle: number;
  /** Edges with end normals further apart than this are creases: never curved (degrees). */
  creaseAngle: number;
  /** Don't split edges shorter than this fraction of the mesh's bounding-box diagonal. */
  minEdge: number;
  /** Refinement passes (each can split an edge again). */
  passes: number;
  /** Taubin smoothing iterations after refinement (0 for none). */
  relax?: number;
}

export const DEFAULT_REFINE: RefineOptions = {
  splitAngle: 14,
  creaseAngle: 70,
  minEdge: 0.004,
  passes: 2,
};

const get3 = (a: ArrayLike<number>, i: number): Vec3 => [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Merge vertices at the same position (first vertex's skin wins); drop degenerate triangles. */
export function weld(mesh: RefineMesh, precision = 1e5): RefineMesh {
  const n = mesh.positions.length / 3;
  const map = new Map<string, number>();
  const remap = new Uint32Array(n);
  const keep: number[] = [];
  for (let i = 0; i < n; i++) {
    const k = get3(mesh.positions, i)
      .map((v) => Math.round(v * precision))
      .join(',');
    let id = map.get(k);
    if (id === undefined) {
      id = keep.length;
      map.set(k, id);
      keep.push(i);
    }
    remap[i] = id;
  }
  const indices: number[] = [];
  const groups: number[] = [];
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const a = remap[mesh.indices[t]!]!;
    const b = remap[mesh.indices[t + 1]!]!;
    const c = remap[mesh.indices[t + 2]!]!;
    if (a === b || b === c || c === a) continue;
    indices.push(a, b, c);
    groups.push(mesh.groups[t / 3]!);
  }
  const pick = <T extends Float32Array | Uint16Array>(src: T | undefined, size: number) => {
    if (!src) return undefined;
    const out = new (src.constructor as new (n: number) => T)(keep.length * size);
    keep.forEach((v, i) => out.set(src.subarray(v * size, v * size + size), i * size));
    return out;
  };
  return {
    positions: pick(mesh.positions, 3)!,
    indices: Uint32Array.from(indices),
    groups: Uint16Array.from(groups),
    joints: pick(mesh.joints, 4),
    weights: pick(mesh.weights, 4),
  };
}

/** Area-weighted vertex normals of a welded mesh. */
export function vertexNormals(mesh: RefineMesh): Float32Array {
  const out = new Float32Array(mesh.positions.length);
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const [a, b, c] = [mesh.indices[t]!, mesh.indices[t + 1]!, mesh.indices[t + 2]!];
    const pa = get3(mesh.positions, a);
    const f = cross(sub(get3(mesh.positions, b), pa), sub(get3(mesh.positions, c), pa));
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) out[v * 3 + k]! += f[k]!;
  }
  for (let i = 0; i < out.length; i += 3) out.set(norm(get3(out, i / 3)), i);
  return out;
}

/** Skin of a vertex halfway between two: the average, top four joints, renormalized. */
function mixSkin(
  joints: Uint16Array,
  weights: Float32Array,
  a: number,
  b: number,
): { j: number[]; w: number[] } {
  const sum = new Map<number, number>();
  for (const v of [a, b]) {
    for (let k = 0; k < 4; k++) {
      const w = weights[v * 4 + k]!;
      if (w <= 0) continue;
      const j = joints[v * 4 + k]!;
      sum.set(j, (sum.get(j) ?? 0) + w / 2);
    }
  }
  const top = [...sum].sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, 4);
  const total = top.reduce((s, [, w]) => s + w, 0) || 1;
  const j = [0, 0, 0, 0];
  const w = [0, 0, 0, 0];
  top.forEach(([jj, ww], i) => {
    j[i] = jj;
    w[i] = ww / total;
  });
  return { j, w };
}

/** One adaptive PN refinement pass over a welded mesh. Returns the input if nothing splits. */
function refinePass(mesh: RefineMesh, opts: RefineOptions, minLen: number): RefineMesh {
  const normals = vertexNormals(mesh);
  const cosSplit = Math.cos((opts.splitAngle * Math.PI) / 180);
  const cosCrease = Math.cos((opts.creaseAngle * Math.PI) / 180);
  const positions = Array.from(mesh.positions);
  const joints = mesh.joints ? Array.from(mesh.joints) : undefined;
  const weights = mesh.weights ? Array.from(mesh.weights) : undefined;
  const mids = new Map<number, number>();
  const n = mesh.positions.length / 3;
  const edgeKey = (a: number, b: number) => (a < b ? a * n + b : b * n + a);

  const midpoint = (a: number, b: number): number => {
    const key = edgeKey(a, b);
    const known = mids.get(key);
    if (known !== undefined) return known;
    const pa = get3(mesh.positions, a);
    const pb = get3(mesh.positions, b);
    const na = get3(normals, a);
    const nb = get3(normals, b);
    const d = sub(pb, pa);
    const c = dot(na, nb);
    if (c >= cosSplit || c < cosCrease || Math.hypot(...d) < minLen) {
      mids.set(key, -1);
      return -1;
    }
    // Midpoint of the cubic PN curve: (Pa + Pb)/2 − (wab·Na + wba·Nb)/8.
    const wab = dot(d, na);
    const wba = -dot(d, nb);
    const m: Vec3 = [0, 1, 2].map(
      (k) => (pa[k]! + pb[k]!) / 2 - (wab * na[k]! + wba * nb[k]!) / 8,
    ) as Vec3;
    const id = positions.length / 3;
    positions.push(...m);
    if (joints && weights && mesh.joints && mesh.weights) {
      const s = mixSkin(mesh.joints, mesh.weights, a, b);
      joints.push(...s.j);
      weights.push(...s.w);
    }
    mids.set(key, id);
    return id;
  };

  const indices: number[] = [];
  const groups: number[] = [];
  const len2 = (a: number, b: number) => {
    const d = sub(get3(positions, a), get3(positions, b));
    return dot(d, d);
  };
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const v = [mesh.indices[t]!, mesh.indices[t + 1]!, mesh.indices[t + 2]!];
    const m = [midpoint(v[0]!, v[1]!), midpoint(v[1]!, v[2]!), midpoint(v[2]!, v[0]!)];
    const g = mesh.groups[t / 3]!;
    const tri = (a: number, b: number, c: number) => {
      indices.push(a, b, c);
      groups.push(g);
    };
    const split = m.map((x) => x >= 0);
    const count = split.filter(Boolean).length;
    if (count === 0) {
      tri(v[0]!, v[1]!, v[2]!);
      continue;
    }
    if (count === 3) {
      tri(v[0]!, m[0]!, m[2]!);
      tri(m[0]!, v[1]!, m[1]!);
      tri(m[2]!, m[1]!, v[2]!);
      tri(m[0]!, m[1]!, m[2]!);
      continue;
    }
    // Rotate so the pattern is canonical: one split → edge 0; two splits → edges 0 and 1.
    const unsplit = split.indexOf(false);
    const r = count === 1 ? split.indexOf(true) : unsplit === 0 ? 1 : unsplit === 1 ? 2 : 0;
    const [a, b, c] = [v[r]!, v[(r + 1) % 3]!, v[(r + 2) % 3]!];
    const [m0, m1] = [m[r]!, m[(r + 1) % 3]!];
    if (count === 1) {
      tri(a, m0, c);
      tri(m0, b, c);
    } else {
      tri(m0, b, m1);
      // The quad a, m0, m1, c: cut along its shorter diagonal.
      if (len2(a, m1) < len2(m0, c)) {
        tri(a, m0, m1);
        tri(a, m1, c);
      } else {
        tri(a, m0, c);
        tri(m0, m1, c);
      }
    }
  }
  if (positions.length === mesh.positions.length) return mesh;
  return {
    positions: Float32Array.from(positions),
    indices: Uint32Array.from(indices),
    groups: Uint16Array.from(groups),
    joints: joints ? Uint16Array.from(joints) : undefined,
    weights: weights ? Float32Array.from(weights) : undefined,
  };
}

function diagonal(positions: Float32Array): number {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3]!, positions[i]!);
    max[i % 3] = Math.max(max[i % 3]!, positions[i]!);
  }
  return Math.hypot(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!);
}

/** Weld, then refine adaptively (see the module comment). */
export function refine(mesh: RefineMesh, opts: RefineOptions = DEFAULT_REFINE): RefineMesh {
  let out = weld(mesh);
  const minLen = diagonal(out.positions) * opts.minEdge;
  for (let p = 0; p < opts.passes; p++) out = refinePass(out, opts, minLen);
  return opts.relax ? taubin(out, opts.relax) : out;
}

/**
 * Shading normals: each corner averages the (area-weighted) normals of the faces around its
 * vertex that are within `creaseAngle` of its own face, so smooth areas are smooth and creases
 * stay sharp. Vertices are split where corners disagree.
 */
export function autoSmooth(mesh: RefineMesh, creaseAngle = DEFAULT_REFINE.creaseAngle): ShadedMesh {
  const tris = mesh.indices.length / 3;
  const faceN: Vec3[] = [];
  const faceA: Vec3[] = [];
  const around = new Map<number, number[]>();
  for (let t = 0; t < tris; t++) {
    const [a, b, c] = [mesh.indices[t * 3]!, mesh.indices[t * 3 + 1]!, mesh.indices[t * 3 + 2]!];
    const pa = get3(mesh.positions, a);
    const f = cross(sub(get3(mesh.positions, b), pa), sub(get3(mesh.positions, c), pa));
    faceA.push(f);
    faceN.push(norm(f));
    for (const v of [a, b, c]) {
      const list = around.get(v);
      if (list) list.push(t);
      else around.set(v, [t]);
    }
  }
  const cosCrease = Math.cos((creaseAngle * Math.PI) / 180);
  const positions: number[] = [];
  const normals: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const out = new Map<string, number>();
  const indices = new Uint32Array(mesh.indices.length);
  for (let t = 0; t < tris; t++) {
    for (let k = 0; k < 3; k++) {
      const v = mesh.indices[t * 3 + k]!;
      const sum: Vec3 = [0, 0, 0];
      for (const f of around.get(v)!) {
        if (dot(faceN[f]!, faceN[t]!) < cosCrease) continue;
        for (let a = 0; a < 3; a++) sum[a] = sum[a]! + faceA[f]![a]!;
      }
      const nrm = norm(sum);
      const key = `${v}:${nrm.map((x) => Math.round(x * 1000)).join(',')}`;
      let id = out.get(key);
      if (id === undefined) {
        id = positions.length / 3;
        out.set(key, id);
        positions.push(...get3(mesh.positions, v));
        normals.push(...nrm);
        if (mesh.joints) joints.push(...mesh.joints.subarray(v * 4, v * 4 + 4));
        if (mesh.weights) weights.push(...mesh.weights.subarray(v * 4, v * 4 + 4));
      }
      indices[t * 3 + k] = id;
    }
  }
  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    indices,
    groups: mesh.groups.slice(),
    joints: mesh.joints ? Uint16Array.from(joints) : undefined,
    weights: mesh.weights ? Float32Array.from(weights) : undefined,
  };
}

/** The triangles of one group, with only the vertices they use. */
export function groupOf(mesh: ShadedMesh, group: number): ShadedMesh {
  const remap = new Map<number, number>();
  const order: number[] = [];
  const indices: number[] = [];
  for (let t = 0; t < mesh.groups.length; t++) {
    if (mesh.groups[t] !== group) continue;
    for (let k = 0; k < 3; k++) {
      const v = mesh.indices[t * 3 + k]!;
      let id = remap.get(v);
      if (id === undefined) {
        id = order.length;
        remap.set(v, id);
        order.push(v);
      }
      indices.push(id);
    }
  }
  const pick = <T extends Float32Array | Uint16Array>(src: T | undefined, size: number) => {
    if (!src) return undefined;
    const out = new (src.constructor as new (n: number) => T)(order.length * size);
    order.forEach((v, i) => out.set(src.subarray(v * size, v * size + size), i * size));
    return out;
  };
  return {
    positions: pick(mesh.positions, 3)!,
    normals: pick(mesh.normals, 3)!,
    indices: Uint32Array.from(indices),
    groups: new Uint16Array(indices.length / 3).fill(group),
    joints: pick(mesh.joints, 4),
    weights: pick(mesh.weights, 4),
  };
}

/**
 * Hair-flow texture coordinates in unit head-box space: u runs around the head (azimuth), v from
 * the crown down (polar angle), so strand streaks along v flow from the crown over the scalp and
 * down a beard. `repeat` tiles the strand texture around the head.
 */
export function hairFlowUVs(positions: Float32Array, center: Vec3, repeat: number): Float32Array {
  const uv = new Float32Array((positions.length / 3) * 2);
  for (let i = 0; i < positions.length / 3; i++) {
    const p = sub(get3(positions, i), center);
    const r = Math.hypot(...p) || 1;
    const azimuth = Math.atan2(p[0], p[2]) / (2 * Math.PI) + 0.5;
    const polar = Math.acos(Math.max(-1, Math.min(1, p[1] / r))) / Math.PI;
    uv[i * 2] = azimuth * repeat;
    uv[i * 2 + 1] = polar * repeat * 0.5;
  }
  return uv;
}

/**
 * Reduce a refined (welded) mesh to about `targetTriangles` with meshoptimizer, keeping the
 * curvature the refinement added: collapses go to flat areas first, guided by vertex normals.
 * Each material group is simplified on its own with its borders locked, so material seams and
 * open edges (neck, cuffs) stay exactly where they were, and vertices only ever collapse onto
 * existing ones (their skin weights stay valid). `maxError` is relative to the mesh's extent.
 * The target counts the whole mesh, locked vertices' triangles included.
 */
export async function decimate(
  mesh: RefineMesh,
  targetTriangles: number,
  maxError = 0.004,
  /** Vertices that must stay (1), with every triangle around them: detail kept at full density. */
  lock: Uint8Array | null = null,
  /**
   * Triangles for given groups, instead of their share of `targetTriangles` (a detail region,
   * such as the hands, with its own budget). Groups not listed share what is left.
   */
  groupTargets: ReadonlyMap<number, number> | null = null,
  /** One more scalar per vertex for the simplifier to keep (a painted crease), and its weight. */
  extra: { data: Float32Array; weight: number } | null = null,
): Promise<RefineMesh> {
  const total = mesh.indices.length / 3;
  if (total <= targetTriangles && !groupTargets) return mesh;
  await MeshoptSimplifier.ready;
  const normals = vertexNormals(mesh);
  let attributes = normals;
  let stride = 3;
  let attributeWeights = [0.6, 0.6, 0.6];
  if (extra) {
    stride = 4;
    attributes = new Float32Array((normals.length / 3) * 4);
    for (let v = 0; v < normals.length / 3; v++) {
      attributes.set(normals.subarray(v * 3, v * 3 + 3), v * 4);
      attributes[v * 4 + 3] = extra.data[v]!;
    }
    attributeWeights = [0.6, 0.6, 0.6, extra.weight];
  }
  const ids = [...new Set(mesh.groups)];
  const counts = new Map<number, number>();
  for (const g of mesh.groups) counts.set(g, (counts.get(g) ?? 0) + 1);
  let fixed = 0;
  let free = 0;
  for (const g of ids) {
    const n = groupTargets?.get(g);
    if (n === undefined) free += counts.get(g)!;
    else fixed += Math.min(n, counts.get(g)!);
  }
  const ratio = Math.min(1, Math.max(0, targetTriangles - fixed) / Math.max(1, free));
  const indices: number[] = [];
  const groups: number[] = [];
  for (const g of ids) {
    const sub: number[] = [];
    for (let t = 0; t < mesh.groups.length; t++) {
      if (mesh.groups[t] === g) sub.push(...mesh.indices.subarray(t * 3, t * 3 + 3));
    }
    const own = groupTargets?.get(g);
    const target =
      own !== undefined
        ? Math.max(3, Math.min(own, sub.length / 3) * 3)
        : Math.max(3, Math.floor((sub.length / 3) * ratio) * 3);
    if (target >= sub.length) {
      for (const i of sub) indices.push(i);
      for (let t = 0; t < sub.length / 3; t++) groups.push(g);
      continue;
    }
    const [out] = MeshoptSimplifier.simplifyWithAttributes(
      Uint32Array.from(sub),
      mesh.positions,
      3,
      attributes,
      stride,
      attributeWeights,
      lock,
      target,
      maxError,
      ['LockBorder'],
    );
    for (const i of out) indices.push(i);
    for (let t = 0; t < out.length / 3; t++) groups.push(g);
  }
  return { ...mesh, indices: Uint32Array.from(indices), groups: Uint16Array.from(groups) };
}

/**
 * Taubin (λ|μ) smoothing of a welded mesh: rounds off planar facets without shrinking it.
 * Vertices on an open edge or on a border between groups stay put, so seams (neck, lips, eye
 * sockets) and anything fitted to them keep their place.
 */
export function taubin(
  mesh: RefineMesh,
  iterations: number,
  lambda = 0.5,
  mu = -0.53,
  /** How far each vertex may move per step (0–1, default 1 everywhere): a masked smooth. */
  mask: Float32Array | null = null,
): RefineMesh {
  const n = mesh.positions.length / 3;
  const neighbours = Array.from({ length: n }, () => new Set<number>());
  const edgeUse = new Map<number, number>();
  const vertexGroup = new Int32Array(n).fill(-1);
  const locked = new Uint8Array(n);
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const g = mesh.groups[t / 3]!;
    for (let k = 0; k < 3; k++) {
      const a = mesh.indices[t + k]!;
      const b = mesh.indices[t + ((k + 1) % 3)]!;
      neighbours[a]!.add(b);
      neighbours[b]!.add(a);
      const key = a < b ? a * n + b : b * n + a;
      edgeUse.set(key, (edgeUse.get(key) ?? 0) + 1);
      if (vertexGroup[a] === -1) vertexGroup[a] = g;
      else if (vertexGroup[a] !== g) locked[a] = 1;
    }
  }
  for (const [key, uses] of edgeUse) {
    if (uses === 1) {
      locked[Math.floor(key / n)] = 1;
      locked[key % n] = 1;
    }
  }
  let pos = mesh.positions.slice();
  const step = (factor: number) => {
    const next = pos.slice();
    for (let v = 0; v < n; v++) {
      const ns = neighbours[v]!;
      const m = mask ? mask[v]! : 1;
      if (locked[v] || ns.size === 0 || m <= 0) continue;
      for (let a = 0; a < 3; a++) {
        let avg = 0;
        for (const u of ns) avg += pos[u * 3 + a]!;
        avg /= ns.size;
        next[v * 3 + a] = pos[v * 3 + a]! + m * factor * (avg - pos[v * 3 + a]!);
      }
    }
    pos = next;
  };
  for (let i = 0; i < iterations; i++) {
    step(lambda);
    step(mu);
  }
  return { ...mesh, positions: pos };
}

/**
 * Smooth the borders between groups (issue #151): a material border follows the source's
 * triangles, so after refining it zigzags (a shirt's neckline read as a torn edge). Each vertex
 * on exactly one border curve (two border edges, no open edge) moves halfway toward the middle
 * of its two border neighbours, `iterations` times. Corners where three groups meet, and open
 * edges, stay put. Returns a new mesh; topology and groups are unchanged.
 */
export function smoothGroupBorders(mesh: RefineMesh, iterations = 4): RefineMesh {
  const edgeGroups = new Map<string, number[]>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (let t = 0; t < mesh.indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = mesh.indices[t + k]!;
      const b = mesh.indices[t + ((k + 1) % 3)]!;
      const list = edgeGroups.get(key(a, b)) ?? [];
      list.push(mesh.groups[t / 3]!);
      edgeGroups.set(key(a, b), list);
    }
  }
  const borderNeighbours = new Map<number, number[]>();
  const pinned = new Set<number>();
  for (const [k, gs] of edgeGroups) {
    const [a, b] = k.split(',').map(Number) as [number, number];
    if (gs.length !== 2) {
      pinned.add(a);
      pinned.add(b);
      continue;
    }
    if (gs[0] === gs[1]) continue;
    for (const [v, w] of [
      [a, b],
      [b, a],
    ] as const) {
      const list = borderNeighbours.get(v) ?? [];
      list.push(w);
      borderNeighbours.set(v, list);
    }
  }
  const positions = Float32Array.from(mesh.positions);
  for (let it = 0; it < iterations; it++) {
    const next = Float32Array.from(positions);
    for (const [v, ns] of borderNeighbours) {
      if (ns.length !== 2 || pinned.has(v)) continue;
      for (let a = 0; a < 3; a++) {
        const mid = (positions[ns[0]! * 3 + a]! + positions[ns[1]! * 3 + a]!) / 2;
        next[v * 3 + a] = (positions[v * 3 + a]! + mid) / 2;
      }
    }
    positions.set(next);
  }
  return { ...mesh, positions };
}

/** A mesh with given shading normals and per-vertex attributes (3 per vertex) to carry along. */
export interface PnMesh {
  positions: Float32Array;
  indices: Uint32Array;
  groups: Uint16Array;
  normals: Float32Array;
  carried: Float32Array[];
}

/**
 * Silhouette-aware tessellation at build time (issue #151): split the edges along which the
 * surface turns (their end normals differ by more than `splitAngle`) far enough that the edge's
 * chord strays from the curve by more than `tolerance` (its sagitta, about length × angle / 8:
 * a long edge across a gentle curve shows as a corner in an outline, a short one around a sharp
 * one does not), at the midpoint of the
 * cubic PN curve through their ends, `passes` times. PN curves meet the tangent plane of every
 * vertex they pass through, so an outline drawn through them is smooth (tangent-continuous) at
 * the old vertices too: a reduced mesh's jaw or cheek loses its corners, and only where the
 * surface curves does it cost triangles. New normals follow the PN quadratic (Vlachos et al.),
 * attributes are interpolated linearly. Edges `splittable` rejects (fine detail, open rims) stay.
 * The normals given are the shading normals the result keeps (for example, those of the
 * full-resolution mesh before it was reduced).
 */
export function pnTessellate(
  mesh: PnMesh,
  splitAngle: number,
  passes: number,
  tolerance: number,
  splittable: (a: number, b: number, mesh: PnMesh) => boolean = () => true,
): PnMesh {
  let cur = mesh;
  const cosSplit = Math.cos((splitAngle * Math.PI) / 180);
  for (let pass = 0; pass < passes; pass++) {
    const n = cur.positions.length / 3;
    const positions = Array.from(cur.positions);
    const normals = Array.from(cur.normals);
    const carried = cur.carried.map((c) => Array.from(c));
    const mids = new Map<number, number>();
    const edgeKey = (a: number, b: number) => (a < b ? a * n + b : b * n + a);
    // Only interior (two-sided) edges split: an open rim stays exactly where it is.
    const uses = new Map<number, number>();
    for (let t = 0; t < cur.indices.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const key = edgeKey(cur.indices[t + k]!, cur.indices[t + ((k + 1) % 3)]!);
        uses.set(key, (uses.get(key) ?? 0) + 1);
      }
    }
    const midpoint = (a: number, b: number): number => {
      const key = edgeKey(a, b);
      const known = mids.get(key);
      if (known !== undefined) return known;
      const pa = get3(cur.positions, a);
      const pb = get3(cur.positions, b);
      const na = get3(cur.normals, a);
      const nb = get3(cur.normals, b);
      const d = sub(pb, pa);
      const l2 = dot(d, d);
      const cos = dot(na, nb);
      if (
        cos >= cosSplit ||
        uses.get(key) !== 2 ||
        (Math.sqrt(l2) * Math.acos(Math.max(-1, Math.min(1, cos)))) / 8 < tolerance ||
        !splittable(a, b, cur)
      ) {
        mids.set(key, -1);
        return -1;
      }
      const wab = dot(d, na);
      const wba = -dot(d, nb);
      const m = [0, 1, 2].map((k) => (pa[k]! + pb[k]!) / 2 - (wab * na[k]! + wba * nb[k]!) / 8);
      const v = (2 * dot(d, [na[0] + nb[0], na[1] + nb[1], na[2] + nb[2]])) / l2;
      const nm = norm([0, 1, 2].map((k) => na[k]! + nb[k]! - v * d[k]!) as Vec3);
      const id = positions.length / 3;
      positions.push(...m);
      normals.push(...nm);
      cur.carried.forEach((src, c) => {
        for (let k = 0; k < 3; k++) carried[c]!.push((src[a * 3 + k]! + src[b * 3 + k]!) / 2);
      });
      mids.set(key, id);
      return id;
    };
    const indices: number[] = [];
    const groups: number[] = [];
    const len2 = (a: number, b: number) => {
      const d = sub(get3(positions, a), get3(positions, b));
      return dot(d, d);
    };
    for (let t = 0; t < cur.indices.length; t += 3) {
      const v = [cur.indices[t]!, cur.indices[t + 1]!, cur.indices[t + 2]!];
      const m = [midpoint(v[0]!, v[1]!), midpoint(v[1]!, v[2]!), midpoint(v[2]!, v[0]!)];
      const g = cur.groups[t / 3]!;
      const tri = (a: number, b: number, c: number) => {
        indices.push(a, b, c);
        groups.push(g);
      };
      const split = m.map((x) => x >= 0);
      const count = split.filter(Boolean).length;
      if (count === 0) {
        tri(v[0]!, v[1]!, v[2]!);
        continue;
      }
      if (count === 3) {
        tri(v[0]!, m[0]!, m[2]!);
        tri(m[0]!, v[1]!, m[1]!);
        tri(m[2]!, m[1]!, v[2]!);
        tri(m[0]!, m[1]!, m[2]!);
        continue;
      }
      const unsplit = split.indexOf(false);
      const r = count === 1 ? split.indexOf(true) : unsplit === 0 ? 1 : unsplit === 1 ? 2 : 0;
      const [a, b, c] = [v[r]!, v[(r + 1) % 3]!, v[(r + 2) % 3]!];
      const [m0, m1] = [m[r]!, m[(r + 1) % 3]!];
      if (count === 1) {
        tri(a, m0, c);
        tri(m0, b, c);
      } else {
        tri(m0, b, m1);
        if (len2(a, m1) < len2(m0, c)) {
          tri(a, m0, m1);
          tri(a, m1, c);
        } else {
          tri(a, m0, c);
          tri(m0, m1, c);
        }
      }
    }
    if (positions.length === cur.positions.length) break;
    cur = {
      positions: Float32Array.from(positions),
      normals: Float32Array.from(normals),
      indices: Uint32Array.from(indices),
      groups: Uint16Array.from(groups),
      carried: carried.map((c) => Float32Array.from(c)),
    };
  }
  return cur;
}
