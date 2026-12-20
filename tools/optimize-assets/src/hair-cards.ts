/**
 * Hair cards (issue #151): the Quaternius hair is a solid, faceted volume, and shells over it
 * still read as a helmet. Each scalp-hair style is now drawn as
 *
 * - an **under-layer**: the style's smoothed volume pulled in a little, opaque, with strand
 *   texture; toward its open edges (the hairline, the nape) its alpha falls off through the
 *   strand heights, so the hairline thins out into separate hairs instead of ending in a line;
 * - **cards**: a few hundred tapered strips laid over that volume along the hair's flow (from
 *   the crown, outward and down), each on its own layer a little above the last. The client
 *   alpha-tests every card against strand height with alpha-to-coverage, so each card is a soft
 *   clump of strands with a thinning, tapered tip, and the outer layers break the silhouette
 *   into strands.
 *
 * Everything is in unit head-box space, so one set of cards fits both bodies. Seeds come from a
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

/** Agent's choice (issue #151), tuned on the turntable and the close-ups. */
export interface CardOptions {
  /** Segments along each card (two triangles each). */
  segments: number;
  /** Card length range (unit head box). */
  length: [number, number];
  /** Card width at the root (unit head box). */
  width: [number, number];
  /** How much narrower the tip is than the root (0..1). */
  taper: number;
  /** Lift above the volume of the innermost and outermost card layers. */
  lift: [number, number];
  /** How far the under-layer sits below the volume. */
  sink: number;
  /** How far in from an open edge the under-layer's hairline fade reaches. */
  fade: number;
  /** How far in from a free edge (a lock's end) the under-layer thins out. */
  tipFade: number;
  /** How much the flow bends down with gravity (0 radiates from the crown). */
  gravity: number;
  /** Random turn of each card's flow (radians). */
  jitter: number;
  /** Clumps across the card map (each card draws one, see `hairCardDetail`). */
  clumps: number;
  /** Seed of the card layout. */
  seed: number;
  /**
   * A card stops where the surface turns to face the skull this much (cosine between its normal
   * and the way out from the skull's middle): the underside of a fringe or a lock's end.
   */
  underside: number;
  /** How close to the scalp an open edge must be to count as a hairline (and fade). */
  hairline: number;
}

export const CARD_OPTIONS: CardOptions = {
  segments: 4,
  length: [0.18, 0.34],
  width: [0.07, 0.12],
  taper: 0.5,
  lift: [0.006, 0.03],
  sink: 0.004,
  fade: 0.05,
  tipFade: 0.05,
  gravity: 0.7,
  jitter: 0.1,
  clumps: 4,
  seed: 151,
  underside: 0.15,
  hairline: 0.025,
};

/** The middle of the skull, in unit head-box space. */
const SKULL_CENTRE: Vec3 = [0, -0.05, 0];

/** Where the flow radiates from: above the head's centre, a little behind. */
const CROWN: Vec3 = [0, 0.15, -0.08];

/** A card mesh or under-layer: textured, with a second UV set and a per-vertex shade. */
export interface CardPiece extends Piece {
  uvs: Float32Array;
  /** Second UV set: cards (along 0 root..1 tip, across -1..1); under-layer (edge fade, 0). */
  uv1: Float32Array;
  /** Per-vertex colour multiplier (deeper layers darker). */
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

/** What cards are laid over: closest points, seed points, and whether a point can be seen. */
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

/**
 * Lay cards over a hair volume, up to `maxTriangles`. Each starts at a random point, walks down
 * the flow over the surface (re-projected every step, so it hugs the volume's shape), and stops
 * early where it would leave the volume, turns under it, or reaches `keepOff` (the face), so no
 * card hangs off a hairline onto the face. `keepOff` gets a random 0..1 per card, so cards stop
 * at different heights (a fringe breaks into locks instead of ending on one line).
 *
 * Each card's sides are projected back onto the surface, so a card bends around the head's
 * curvature instead of standing off it as a flat slab. Whatever its length, a card shows one whole clump of
 * the card map from root to tip (v 0..1), so every card ends in the clump's soft, uneven tips
 * rather than a cut edge.
 */
export function layCards(
  guide: HairSurface,
  maxTriangles: number,
  keepOff: (p: Vec3, jitter: number) => boolean = () => false,
  opts: CardOptions = CARD_OPTIONS,
  /** How likely a seed point is kept (0..1): more cards where the edge of a style shows. */
  prefer: (p: Vec3) => number = () => 1,
): CardPiece {
  const random = rng(opts.seed);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const uv1: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const lerp = (r: [number, number], t: number) => r[0] + (r[1] - r[0]) * t;
  const perCard = opts.segments * 2;
  // Cards that stop early are short: keep laying them until the budget is spent.
  const attempts = (4 * maxTriangles) / perCard;
  for (let c = 0; c < attempts && indices.length / 3 + perCard <= maxTriangles; c++) {
    const length = lerp(opts.length, random());
    const width = lerp(opts.width, random());
    const layer = random();
    const lift = lerp(opts.lift, layer);
    const turn = (random() - 0.5) * 2 * opts.jitter;
    const clump = Math.floor(random() * opts.clumps);
    const jitter = random();
    const step = length / opts.segments;
    const seed = () => {
      let p = guide.sample(random);
      for (let tries = 0; tries < 8 && random() > prefer(p); tries++) p = guide.sample(random);
      return guide.closest(p);
    };
    let hit = seed();
    // Seeds buried inside the volume are drawn again (a few tries, then the card is dropped).
    for (let tries = 0; tries < 8 && !guide.exposed(hit.point, hit.normal); tries++) {
      hit = seed();
    }
    if (!guide.exposed(hit.point, hit.normal)) continue;
    if (keepOff(hit.point, jitter)) continue;
    const spine: { point: Vec3; normal: Vec3; flow: Vec3 }[] = [];
    for (let k = 0; k <= opts.segments; k++) {
      const flow = rotate(flowAt(hit.point, hit.normal, opts.gravity), hit.normal, turn);
      spine.push({ point: hit.point, normal: hit.normal, flow });
      if (k === opts.segments) break;
      const ahead = add(hit.point, scale(flow, step));
      const next = guide.closest(ahead);
      // Off the volume's edge: the projection falls well short of the step.
      if (next.distance > step * 0.5) break;
      // Round the edge onto the underside, facing the skull: the hair ends there.
      if (dot(next.normal, norm(sub(next.point, SKULL_CENTRE))) < opts.underside) break;
      // Never down over the face.
      if (keepOff(next.point, jitter)) break;
      hit = next;
    }
    if (spine.length < 3) continue;
    const base = positions.length / 3;
    const last = spine.length - 1;
    // Texture v by arc length over the card's own length: one whole clump, root to tip.
    const arc = [0];
    for (let k = 1; k < spine.length; k++) {
      arc.push(arc[k - 1]! + len(sub(spine[k]!.point, spine[k - 1]!.point)));
    }
    const total = arc[last]! || 1;
    const column = (u: number) => (clump + 0.5 + u * 0.47) / opts.clumps;
    spine.forEach((s, k) => {
      const t = arc[k]! / total;
      const half = (width / 2) * (1 - opts.taper * t);
      const side = norm(cross(s.normal, s.flow));
      for (const a of [-1, 1]) {
        // Each side is projected back onto the surface: the card wraps the head's curvature
        // across its width (a card of up to 3 cm strays from the curve by under a millimetre
        // between its sides), instead of standing off it as a flat slab.
        const on = guide.closest(add(s.point, scale(side, a * half)));
        positions.push(...add(on.point, scale(on.normal, lift)));
        normals.push(...norm(add(s.normal, on.normal)));
        uvs.push(column(a), 0.01 + 0.98 * t);
        uv1.push(t, a);
        const shade = 0.84 + 0.16 * layer;
        colors.push(shade, shade, shade);
      }
    });
    for (let k = 0; k < last; k++) {
      const v = base + k * 2;
      // Wound so the face's normal points out of the hair like the vertex normals: double-sided
      // cards flip their normal on back faces, and cards wound the other way were lit from
      // inside (black).
      indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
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

/**
 * The under-layer: the volume pulled in by `sink`, with `uv1.x` its edge fade: 1 on an open
 * edge, 0 from `fade` in along the mesh for an edge that lies on the scalp (a hairline), and
 * from `tipFade` in for a free edge (the end of a loose lock), so a long style's under-layer
 * thins out into its strands instead of ending in a straight, torn edge. Edge distance is
 * measured along the mesh's edges (Dijkstra). The layer is deeper than the cards: darker.
 */
export function underLayer(
  piece: Piece,
  uvs: Float32Array,
  onScalp: (p: Vec3) => boolean,
  opts: CardOptions = CARD_OPTIONS,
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

function cardPrimitive(doc: Document, piece: CardPiece, material: Material) {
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

/** Add a carded hair style as a rigid mesh node under `parent`: its under-layer, then its cards. */
export function addCardedPiece(
  doc: Document,
  parent: Node,
  name: string,
  under: CardPiece,
  underMaterial: Material,
  cards: CardPiece,
  cardMaterial: Material,
): Node {
  const mesh = doc
    .createMesh(name)
    .addPrimitive(cardPrimitive(doc, under, underMaterial))
    .addPrimitive(cardPrimitive(doc, cards, cardMaterial));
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
