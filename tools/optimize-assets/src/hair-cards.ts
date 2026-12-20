/**
 * Shared pieces of the stylized scalp hair (issue #151; art direction: stylized, not
 * realistic): the style's smooth envelope (`Envelope`, the Quaternius volume grown, filled and
 * blurred into a signed distance field), the hair's flow over it (`flowAt`), a fixed-seed
 * generator (the build is reproducible) and the glTF primitive a hair piece is written as.
 * The hair itself is sculpted as one implicit solid in `hair-sculpt.ts`.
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
import { vertexNormals, weld } from './smooth-mesh';

/** Where the flow radiates from: above the head's centre, a little behind. */
const CROWN: Vec3 = [0, 0.15, -0.08];

/** A textured hair piece: flow UVs, a second UV set and a per-vertex shade. */
export interface CardPiece extends Piece {
  uvs: Float32Array;
  /** Second UV set: (edge cut 0..1, 0); 0 throughout on sculpted hair (no cut edges). */
  uv1: Float32Array;
  /** Per-vertex colour multiplier (roots and grooves darker). */
  colors: Float32Array;
  /**
   * Per-vertex strand direction (xyz, w = 1): the direction in which the flow coordinate v grows.
   * Smooth across triangles, so the strand highlight has no flat planes. Optional: without it
   * the client derives the direction per pixel.
   */
  tangents?: Float32Array;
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
export class Envelope {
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

function hairPrimitive(doc: Document, piece: CardPiece, material: Material) {
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const acc = (type: 'VEC2' | 'VEC3' | 'VEC4' | 'SCALAR', array: Float32Array | Uint32Array) =>
    doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  return doc
    .createPrimitive()
    .setAttribute('POSITION', acc('VEC3', piece.positions))
    .setAttribute('NORMAL', acc('VEC3', piece.normals))
    .setAttribute('TEXCOORD_0', acc('VEC2', piece.uvs))
    .setAttribute('TEXCOORD_1', acc('VEC2', piece.uv1))
    .setAttribute('COLOR_0', acc('VEC3', piece.colors))
    .setAttribute('TANGENT', piece.tangents ? acc('VEC4', piece.tangents) : null)
    .setIndices(acc('SCALAR', piece.indices))
    .setMaterial(material);
}

/** Add a sculpted scalp-hair style (one primitive) as a mesh node under `parent`. */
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
