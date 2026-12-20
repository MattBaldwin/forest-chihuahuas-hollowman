/**
 * Stylized scalp hair (issue #151; art direction: stylized, not realistic). The Quaternius hair
 * is a solid, faceted volume. Each scalp-hair style is drawn as one opaque piece:
 *
 * - a **mass** (the under-layer): the style's volume, reduced, moved onto its smooth envelope
 *   and shaded with the envelope's normals; cut away in front of the ears and from the
 *   forehead, and cut back to a clean line at every open edge;
 * - **sculpted locks** over it: a couple of dozen smooth tubes with an elliptical cross-section,
 *   each following the hair's flow over the envelope (from the crown, outward and down) and
 *   tapering to a point. Fringe locks start on the front of the crown and sweep forward over
 *   the forehead, ending at uneven heights.
 *
 * Everything is in unit head-box space, so one layout fits both bodies. Roots come from a
 * fixed-seed generator: the build is reproducible.
 */
import type { Document, Material, Node } from '@gltf-transform/core';
import type { Piece, Vec3 } from './player-bodies';
import {
  blurField,
  fieldNormal,
  type Grid,
  gridAround,
  projectToSurface,
  sampleField,
  signedField,
} from './head-sculpt';
import { autoSmooth, decimate, vertexNormals, weld } from './smooth-mesh';

/** The under-layer (agent's choice, issue #151), in unit head-box units. */
export interface UnderOptions {
  /** How far the under-layer sits below the volume. */
  sink: number;
  /** How far in from a hairline (an open edge on the scalp) its edge cut reaches. */
  fade: number;
  /** How far in from a free edge (the end of the mass) its edge cut reaches. */
  tipFade: number;
  /** How close to the scalp an open edge must be to count as a hairline. */
  hairline: number;
}

export const UNDER_OPTIONS: UnderOptions = {
  sink: 0.004,
  fade: 0.02,
  tipFade: 0.03,
  hairline: 0.025,
};

/** The middle of the skull, in unit head-box space. */
const SKULL_CENTRE: Vec3 = [0, -0.05, 0];

/** Where the flow radiates from: above the head's centre, a little behind. */
const CROWN: Vec3 = [0, 0.15, -0.08];

/** A textured hair piece (mass or locks): a second UV set and a per-vertex shade. */
export interface CardPiece extends Piece {
  uvs: Float32Array;
  /** Second UV set: (edge cut 0..1, 0); locks are 0 throughout. */
  uv1: Float32Array;
  /** Per-vertex colour multiplier (lock roots and undersides darker). */
  colors: Float32Array;
}

/** mulberry32: a small, fixed-seed generator (the asset build must be reproducible). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: Vec3): Vec3 => scale(a, 1 / (len(a) || 1));
const at = (a: Float32Array, i: number): Vec3 => [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!];

/** The closest point on triangle abc to p, with its barycentric weights. */
function closestOnTriangle(p: Vec3, a: Vec3, b: Vec3, c: Vec3): [Vec3, Vec3] {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return [a, [1, 0, 0]];
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return [b, [0, 1, 0]];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return [add(a, scale(ab, v)), [1 - v, v, 0]];
  }
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return [c, [0, 0, 1]];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return [add(a, scale(ac, w)), [1 - w, 0, w]];
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return [add(b, scale(sub(c, b), w)), [0, 1 - w, w]];
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return [add(a, add(scale(ab, v), scale(ac, w))), [1 - v - w, v, w]];
}

/** A welded hair volume with smooth normals, queried for closest points. */
export class Guide {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly normals: Float32Array;
  /** Bounding sphere per triangle (centre, radius), to skip far triangles quickly. */
  private readonly spheres: Float32Array;

  constructor(piece: Piece) {
    const welded = weld({
      positions: piece.positions,
      indices: piece.indices,
      groups: new Uint16Array(piece.indices.length / 3),
    });
    this.positions = welded.positions;
    this.indices = welded.indices;
    this.normals = vertexNormals(welded);
    const tris = this.indices.length / 3;
    this.spheres = new Float32Array(tris * 4);
    for (let t = 0; t < tris; t++) {
      const [a, b, c] = this.corners(t);
      const centre = scale(add(add(a, b), c), 1 / 3);
      const r = Math.max(len(sub(a, centre)), len(sub(b, centre)), len(sub(c, centre)));
      this.spheres.set([...centre, r], t * 4);
    }
  }

  corners(t: number): [Vec3, Vec3, Vec3] {
    return [0, 1, 2].map((k) => at(this.positions, this.indices[t * 3 + k]!)) as [Vec3, Vec3, Vec3];
  }

  /** The closest point on the volume to `p`, its smooth normal and its distance. */
  closest(p: Vec3): { point: Vec3; normal: Vec3; distance: number } {
    let best = { d: Infinity, q: p, t: 0, w: [1, 0, 0] as Vec3 };
    for (let t = 0; t < this.indices.length / 3; t++) {
      const s = this.spheres;
      const dc = Math.hypot(p[0] - s[t * 4]!, p[1] - s[t * 4 + 1]!, p[2] - s[t * 4 + 2]!);
      if (dc - s[t * 4 + 3]! >= best.d) continue;
      const [a, b, c] = this.corners(t);
      const [q, w] = closestOnTriangle(p, a, b, c);
      const d = len(sub(p, q));
      if (d < best.d) best = { d, q, t, w };
    }
    const n = [0, 1, 2].reduce<Vec3>(
      (sum, k) => add(sum, scale(at(this.normals, this.indices[best.t * 3 + k]!), best.w[k]!)),
      [0, 0, 0],
    );
    return { point: best.q, normal: norm(n), distance: best.d };
  }

  /**
   * Whether `p` (on the volume, normal `n`) can be seen from outside along its normal: no other
   * part of the volume within `reach` above it (an under-cap's surface, buried under strands, is
   * not). Möller–Trumbore against every nearby triangle.
   */
  exposed(p: Vec3, n: Vec3, reach = 0.2): boolean {
    const o = add(p, scale(n, 1e-3));
    for (let t = 0; t < this.indices.length / 3; t++) {
      const s = this.spheres;
      const centre: Vec3 = [s[t * 4]!, s[t * 4 + 1]!, s[t * 4 + 2]!];
      if (len(sub(centre, o)) > reach + s[t * 4 + 3]!) continue;
      const [a, b, c] = this.corners(t);
      const e1 = sub(b, a);
      const e2 = sub(c, a);
      const h = cross(n, e2);
      const det = dot(e1, h);
      if (Math.abs(det) < 1e-12) continue;
      const f = 1 / det;
      const q = sub(o, a);
      const u = f * dot(q, h);
      if (u < 0 || u > 1) continue;
      const qe = cross(q, e1);
      const v = f * dot(n, qe);
      if (v < 0 || u + v > 1) continue;
      const d = f * dot(e2, qe);
      if (d > 1e-4 && d < reach) return false;
    }
    return true;
  }

  /** A point spread evenly over the volume's area (`random` in 0..1). */
  sample(random: () => number): Vec3 {
    const tris = this.indices.length / 3;
    if (!this.cumulative) {
      this.cumulative = new Float32Array(tris);
      let sum = 0;
      for (let t = 0; t < tris; t++) {
        const [a, b, c] = this.corners(t);
        sum += len(cross(sub(b, a), sub(c, a))) / 2;
        this.cumulative[t] = sum;
      }
    }
    const total = this.cumulative[tris - 1]!;
    const target = random() * total;
    let lo = 0;
    let hi = tris - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cumulative[mid]! < target) lo = mid + 1;
      else hi = mid;
    }
    const [a, b, c] = this.corners(lo);
    let u = random();
    let v = random();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    return add(a, add(scale(sub(b, a), u), scale(sub(c, a), v)));
  }

  private cumulative?: Float32Array;
}

/** What locks are laid over: closest points, seed points, and whether a point can be seen. */
export interface HairSurface {
  closest(p: Vec3): { point: Vec3; normal: Vec3; distance: number };
  sample(random: () => number): Vec3;
  exposed(p: Vec3, n: Vec3): boolean;
}

/** The envelope's field (agent's choice, issue #151), in unit head-box units. */
export const ENVELOPE = { cell: 0.012, band: 0.08, blur: 2.5, dilate: 0.02 };

/**
 * A hair volume's smooth outer envelope: the zero level of its signed distance field, blurred.
 * The Quaternius hair is spiky strips over a cap; the blur rounds the spikes into soft clumps
 * and closes the gaps between strips, and the field has no inner surfaces (the cap under the
 * strands is inside it), so every point of it is outside hair. The volume is grown by `dilate`
 * before blurring, so thin locks keep their place in it. Unknown cells (beyond the
 * field's band) are outside if the grid's border reaches them, inside otherwise.
 */
export class Envelope implements HairSurface {
  readonly field: Float32Array;
  readonly grid: Grid;
  private readonly volume: Guide;

  constructor(piece: Piece, opts = ENVELOPE) {
    this.volume = new Guide(piece);
    const margin = Math.ceil(opts.band / opts.cell) + Math.ceil(opts.blur * 3) + 2;
    this.grid = gridAround(piece.positions, opts.cell, margin);
    this.field = signedField(
      { positions: piece.positions, indices: piece.indices },
      this.grid,
      opts.band,
    );
    fillFromOutside(this.field, this.grid, opts.band);
    // Thin strips would blur away (a slab thinner than the blur averages out to "outside"):
    // grow the volume first, so the envelope sits `dilate` outside the hair.
    for (let i = 0; i < this.field.length; i++) this.field[i] = this.field[i]! - opts.dilate;
    blurField(this.field, this.grid, opts.blur);
  }

  closest(p: Vec3) {
    const point = projectToSurface(this.field, this.grid, p);
    return {
      point,
      normal: fieldNormal(this.field, this.grid, point),
      distance: len(sub(p, point)),
    };
  }

  /** A seed on the volume's own surface, then onto the envelope. */
  sample(random: () => number): Vec3 {
    return this.volume.sample(random);
  }

  exposed(): boolean {
    return true;
  }

  /** How far `p` is outside the envelope (negative inside). */
  distance(p: Vec3): number {
    return sampleField(this.field, this.grid, p);
  }
}

/** Unknown (NaN) cells: `band` if the grid's border reaches them through unknown cells, else `-band`. */
export function fillFromOutside(field: Float32Array, grid: Grid, band: number): void {
  const [nx, ny, nz] = grid.dims;
  const outside = new Uint8Array(field.length);
  const stack: number[] = [];
  const push = (i: number, j: number, k: number) => {
    if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return;
    const c = i + nx * (j + ny * k);
    if (outside[c] || !Number.isNaN(field[c]!)) return;
    outside[c] = 1;
    stack.push(c);
  };
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        if (i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1)
          push(i, j, k);
  while (stack.length) {
    const c = stack.pop()!;
    const i = c % nx;
    const j = Math.floor(c / nx) % ny;
    const k = Math.floor(c / (nx * ny));
    push(i + 1, j, k);
    push(i - 1, j, k);
    push(i, j + 1, k);
    push(i, j - 1, k);
    push(i, j, k + 1);
    push(i, j, k - 1);
  }
  for (let c = 0; c < field.length; c++) {
    if (Number.isNaN(field[c]!)) field[c] = outside[c] ? band : -band;
  }
}

/** The flow direction at a point of the volume: from the crown, bent down by gravity. */
export function flowAt(p: Vec3, normal: Vec3, gravity: number): Vec3 {
  const out = add(norm(sub(p, CROWN)), [0, -gravity, 0]);
  const tangent = sub(out, scale(normal, dot(out, normal)));
  if (len(tangent) > 1e-4) return norm(tangent);
  // At the crown itself: any direction across the surface.
  return norm(cross(normal, Math.abs(normal[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]));
}

/** Rotate `v` about `axis` (unit) by `angle`. */
function rotate(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return add(add(scale(v, c), scale(cross(axis, v), s)), scale(axis, dot(axis, v) * (1 - c)));
}

/** Sculpted locks (agent's choice, issue #151 review): sizes in unit head-box units. */
export interface LockOptions {
  /** Segments along a lock. */
  segments: number;
  /** Vertices around a lock's cross-section (an ellipse). */
  ring: number;
  /** Length range; a lock that meets the face or the volume's edge stops early. */
  length: [number, number];
  /** Width range at a lock's widest. */
  width: [number, number];
  /** Thickness as a share of the width. */
  thickness: number;
  /** How far a lock's middle stands off the volume. */
  lift: number;
  /** How much the flow bends down with gravity (0 radiates from the crown). */
  gravity: number;
  /** Random turn of each lock's flow (radians). */
  jitter: number;
  /** Candidates drawn for each lock's root; the one farthest from the roots so far wins. */
  candidates: number;
  /** Strand-texture span across a lock (u), and along it per unit length (v). */
  uv: [number, number];
  /** A lock stops where the surface turns to face the skull this much (see `layLocks`). */
  underside: number;
  /** A lock stops where the surface turns more than this in one step (cosine). */
  bend: number;
  seed: number;
}

export const LOCK_OPTIONS: LockOptions = {
  segments: 6,
  ring: 8,
  length: [0.3, 0.55],
  width: [0.14, 0.22],
  thickness: 0.28,
  lift: 0.004,
  gravity: 0.7,
  jitter: 0.18,
  candidates: 12,
  uv: [0.03, 0.5],
  underside: 0.15,
  bend: 0.75,
  seed: 151,
};

/** A lock's half-width along it (0 root .. 1 tip): full early on, tapering to a point. */
export const lockProfile = (t: number) => Math.min(1, 0.7 + 1.5 * t) * Math.pow(1 - t, 0.75);

/**
 * Lay sculpted locks over a hair volume, up to `maxTriangles`. Each starts at a root on the
 * volume (best of a few candidates: far from the roots so far, weighted by `prefer`), walks down
 * the flow over the surface (re-projected every step, so it hugs the volume's shape), and stops
 * early where it would leave the volume, turn under it, or reach `keepOff` (the face). `keepOff`
 * gets a random 0..1 per lock, so locks stop at different heights: a fringe breaks into locks of
 * uneven length, never one line.
 *
 * A lock is a closed tube with an elliptical cross-section, its width following `lockProfile`
 * over its own length, so it always ends in a point. Its root sinks into the volume, its
 * middle stands off it by `lift`. Smooth (analytic) normals; opaque (`uv1` 0). `COLOR_0` is a
 * little darker at the root and on the underside.
 */
export function layLocks(
  guide: HairSurface,
  maxTriangles: number,
  keepOff: (p: Vec3, jitter: number) => boolean = () => false,
  opts: LockOptions = LOCK_OPTIONS,
  prefer: (p: Vec3) => number = () => 1,
): CardPiece {
  const random = rng(opts.seed);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const uv1: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const roots: Vec3[] = [];
  const lerp = (r: [number, number], t: number) => r[0] + (r[1] - r[0]) * t;
  const R = opts.ring;
  const perLock = opts.segments * R * 2;
  const attempts = (12 * maxTriangles) / perLock;
  for (let c = 0; c < attempts && indices.length / 3 + perLock <= maxTriangles; c++) {
    const length = lerp(opts.length, random());
    const width = lerp(opts.width, random());
    const turn = (random() - 0.5) * 2 * opts.jitter;
    const jitter = random();
    const u0 = random();
    const step = length / opts.segments;
    // Best candidate: spread the roots evenly, more of them where `prefer` is high.
    let hit: ReturnType<HairSurface['closest']> | undefined;
    let best = -1;
    for (let k = 0; k < opts.candidates; k++) {
      const h = guide.closest(guide.sample(random));
      if (!guide.exposed(h.point, h.normal) || keepOff(h.point, jitter)) continue;
      const gap = roots.reduce((m, r) => Math.min(m, len(sub(r, h.point))), 1);
      const score = gap * (0.4 + prefer(h.point));
      if (score > best) [best, hit] = [score, h];
    }
    if (!hit) continue;
    const spine: { point: Vec3; normal: Vec3; flow: Vec3 }[] = [];
    let at = hit;
    for (let k = 0; k <= opts.segments; k++) {
      const flow = rotate(flowAt(at.point, at.normal, opts.gravity), at.normal, turn);
      spine.push({ point: at.point, normal: at.normal, flow });
      if (k === opts.segments) break;
      const next = guide.closest(add(at.point, scale(flow, step)));
      if (next.distance > step * 0.5) break;
      if (dot(next.normal, norm(sub(next.point, SKULL_CENTRE))) < opts.underside) break;
      if (keepOff(next.point, jitter)) break;
      // Around a sharp turn of the surface (the volume's rim): stop rather than kink.
      if (dot(next.normal, at.normal) < opts.bend) break;
      at = next;
    }
    if (spine.length < 4) continue;
    // Smooth the spine (its ends fixed) and re-seat it on the surface: no kinks or twists.
    for (let pass = 0; pass < 3; pass++) {
      for (let k = 1; k < spine.length - 1; k++) {
        const mid = scale(add(spine[k - 1]!.point, spine[k + 1]!.point), 0.5);
        const on = guide.closest(scale(add(spine[k]!.point, mid), 0.5));
        spine[k] = { ...spine[k]!, point: on.point, normal: on.normal };
      }
    }
    for (let k = 0; k < spine.length; k++) {
      const ahead = spine[Math.min(k + 1, spine.length - 1)]!.point;
      const behind = spine[Math.max(k - 1, 0)]!.point;
      const d = sub(ahead, behind);
      const n = spine[k]!.normal;
      spine[k]!.flow = norm(sub(d, scale(n, dot(d, n))));
    }
    roots.push(hit.point);
    const base = positions.length / 3;
    const last = spine.length - 1;
    const arc = [0];
    for (let k = 1; k < spine.length; k++) {
      arc.push(arc[k - 1]! + len(sub(spine[k]!.point, spine[k - 1]!.point)));
    }
    const total = arc[last]!;
    spine.forEach((s, k) => {
      const t = arc[k]! / total;
      // Never wider than about half its own length: a lock that stops early is a slender spike.
      const w = Math.max((Math.min(width, total * 0.45) / 2) * lockProfile(t), 1e-4);
      const h = w * opts.thickness;
      const side = norm(cross(s.normal, s.flow));
      // Root sunk into the volume, rising to stand off it by `lift`.
      const centre = add(s.point, scale(s.normal, h * 0.4 + opts.lift * Math.min(1, t * 2)));
      const shade = 0.8 + 0.2 * Math.min(1, t * 3);
      for (let j = 0; j < R; j++) {
        const a = (2 * Math.PI * j) / R;
        const [ca, sa] = [Math.cos(a), Math.sin(a)];
        positions.push(...add(centre, add(scale(side, ca * w), scale(s.normal, sa * h))));
        normals.push(...norm(add(scale(side, ca / w), scale(s.normal, sa / h))));
        uvs.push(u0 + opts.uv[0] * (0.5 + 0.5 * ca), arc[k]! * opts.uv[1]);
        uv1.push(0, 0);
        const under = sa < 0 ? 0.7 : 1;
        colors.push(shade * under, shade * under, shade * under);
      }
    });
    for (let k = 0; k < last; k++) {
      for (let j = 0; j < R; j++) {
        const a = base + k * R + j;
        const b = base + k * R + ((j + 1) % R);
        // Outward-facing: the ring runs from the side vector toward the normal.
        indices.push(a, b, a + R, b, b + R, a + R);
      }
    }
  }
  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    indices: Uint32Array.from(indices),
    uvs: Float32Array.from(uvs),
    uv1: Float32Array.from(uv1),
    colors: Float32Array.from(colors),
  };
}

/** One piece from several (indices offset). */
export function mergeCardPieces(pieces: CardPiece[]): CardPiece {
  const cat = (f: (p: CardPiece) => Float32Array) => {
    const out = new Float32Array(pieces.reduce((n, p) => n + f(p).length, 0));
    let o = 0;
    for (const p of pieces) out.set(f(p), (o += f(p).length) - f(p).length);
    return out;
  };
  const indices: number[] = [];
  let base = 0;
  for (const p of pieces) {
    for (const i of p.indices) indices.push(i + base);
    base += p.positions.length / 3;
  }
  return {
    positions: cat((p) => p.positions),
    normals: cat((p) => p.normals),
    uvs: cat((p) => p.uvs),
    uv1: cat((p) => p.uv1),
    colors: cat((p) => p.colors),
    indices: Uint32Array.from(indices),
  };
}

/**
 * The under-layer (the mass): the volume pulled in by `sink`, with `uv1.x` its edge cut: 1 on an
 * open edge, 0 from `fade` in along the mesh for an edge that lies on the scalp (a hairline),
 * and from `tipFade` in for a free edge. The client cuts the mass back where it passes 0.47, a
 * clean antialiased line partway across the edge triangles. Edge distance is measured along the
 * mesh's edges (Dijkstra). A little darker than the locks over it.
 */
export function underLayer(
  piece: Piece,
  uvs: Float32Array,
  onScalp: (p: Vec3) => boolean,
  opts: UnderOptions = UNDER_OPTIONS,
): CardPiece {
  const count = piece.positions.length / 3;
  // Open edges, by position (the piece's vertices may be split at creases).
  const key = (i: number) =>
    [0, 1, 2].map((a) => Math.round(piece.positions[i * 3 + a]! * 1e4)).join(',');
  const edgeUse = new Map<string, number>();
  const ekey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const neighbours = new Map<string, Map<string, number>>();
  for (let t = 0; t < piece.indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const i = piece.indices[t + k]!;
      const j = piece.indices[t + ((k + 1) % 3)]!;
      const [a, b] = [key(i), key(j)];
      if (a === b) continue;
      edgeUse.set(ekey(a, b), (edgeUse.get(ekey(a, b)) ?? 0) + 1);
      const d = len(sub(at(piece.positions, i), at(piece.positions, j)));
      for (const [x, y] of [
        [a, b],
        [b, a],
      ] as const) {
        const m = neighbours.get(x) ?? new Map<string, number>();
        m.set(y, d);
        neighbours.set(x, m);
      }
    }
  }
  const where = new Map<string, Vec3>();
  for (let i = 0; i < count; i++) where.set(key(i), at(piece.positions, i));
  /** Distance along the mesh from the open edges `seed` accepts, up to `reach`. */
  const distanceFrom = (seed: (p: Vec3) => boolean, reach: number) => {
    const dist = new Map<string, number>();
    const queue: [number, string][] = [];
    for (const [e, uses] of edgeUse) {
      if (uses !== 1) continue;
      for (const v of e.split('|')) {
        if (!seed(where.get(v)!)) continue;
        dist.set(v, 0);
        queue.push([0, v]);
      }
    }
    // Small graphs: a sorted array is a fine priority queue.
    while (queue.length) {
      queue.sort((x, y) => y[0] - x[0]);
      const [d, v] = queue.pop()!;
      if (d > (dist.get(v) ?? Infinity) || d > reach) continue;
      for (const [w, e] of neighbours.get(v) ?? []) {
        const nd = d + e;
        if (nd < (dist.get(w) ?? Infinity)) {
          dist.set(w, nd);
          queue.push([nd, w]);
        }
      }
    }
    return dist;
  };
  const scalpEdge = distanceFrom(onScalp, opts.fade);
  const freeEdge = distanceFrom((p) => !onScalp(p), opts.tipFade);
  const positions = new Float32Array(count * 3);
  const uv1 = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const n = at(piece.normals, i);
    positions.set(sub(at(piece.positions, i), scale(n, opts.sink)), i * 3);
    const ds = scalpEdge.get(key(i)) ?? Infinity;
    const df = freeEdge.get(key(i)) ?? Infinity;
    uv1[i * 2] = Math.max(0, 1 - ds / opts.fade, 1 - df / opts.tipFade);
  }
  return {
    positions,
    normals: Float32Array.from(piece.normals),
    indices: Uint32Array.from(piece.indices),
    uvs: Float32Array.from(uvs),
    uv1,
    colors: new Float32Array(count * 3).fill(0.7),
  };
}

/** Reduce a smoothed piece to about `triangles` (welded, then re-shaded). */
export async function reducePiece(piece: Piece, triangles: number, maxError = 0.1): Promise<Piece> {
  const welded = weld({
    positions: piece.positions,
    indices: piece.indices,
    groups: new Uint16Array(piece.indices.length / 3),
  });
  const shaded = autoSmooth(await decimate(welded, triangles, maxError));
  return { positions: shaded.positions, normals: shaded.normals, indices: shaded.indices };
}

function hairPrimitive(doc: Document, piece: CardPiece, material: Material) {
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const acc = (type: 'VEC2' | 'VEC3' | 'SCALAR', array: Float32Array | Uint32Array) =>
    doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  return doc
    .createPrimitive()
    .setAttribute('POSITION', acc('VEC3', piece.positions))
    .setAttribute('NORMAL', acc('VEC3', piece.normals))
    .setAttribute('TEXCOORD_0', acc('VEC2', piece.uvs))
    .setAttribute('TEXCOORD_1', acc('VEC2', piece.uv1))
    .setAttribute('COLOR_0', acc('VEC3', piece.colors))
    .setIndices(acc('SCALAR', piece.indices))
    .setMaterial(material);
}

/** Add a scalp-hair style (under-layer and locks, one primitive) as a mesh node under `parent`. */
export function addHairPiece(
  doc: Document,
  parent: Node,
  name: string,
  piece: CardPiece,
  material: Material,
): Node {
  const mesh = doc.createMesh(name).addPrimitive(hairPrimitive(doc, piece, material));
  const node = doc.createNode(name).setMesh(mesh);
  parent.addChild(node);
  return node;
}

/** Smooth vertex normals for a piece whose positions moved (welded first, so seams stay shut). */
export function reshade(piece: Piece): Piece {
  const welded = weld({
    positions: piece.positions,
    indices: piece.indices,
    groups: new Uint16Array(piece.indices.length / 3),
  });
  return { positions: welded.positions, normals: vertexNormals(welded), indices: welded.indices };
}
