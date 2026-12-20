/**
 * Sculpted scalp hair (issue #151; art direction: "stylized, not realistic", "strong shapes").
 * Each scalp style is modelled as one implicit solid, a signed distance field, and meshed once:
 *
 * - **Mass.** The style's smooth envelope (`Envelope`: its source volume, grown and blurred),
 *   with soft clump grooves pressed into it. Clumps are broad bands that follow the hair's flow
 *   over the envelope (from the crown, out and down); between them the surface sinks by
 *   `groove`, with a rounded profile, so the grooves are part of the shape, not of a texture.
 * - **Hairline.** The mass is solid down into the skull, and a smooth cutter takes it off the
 *   face: below a hairline curve (per style, by azimuth) and near the skin. The cutter's wall
 *   leans back over the hair, so the hair's surface runs down into the skin at a shallow angle
 *   and meets it along a smooth curve: a tucked edge, never a cut line or a wall.
 * - **Fringe.** A scalloped hairline (`ScallopSpec`): rounded lobes over the forehead.
 * - **Locks** (optional, `LockSpec`): tubes with an elliptical section along Catmull-Rom spines
 *   over the skull, closing in round lobes, blended into the mass with a smooth union.
 *
 * Every join is a smooth min or max, and the whole field gets a light blur, so no crease
 * survives. The zero level is meshed by surface nets on a fine grid, projected onto the level,
 * reduced by meshoptimizer to the style's budget and shaded with the field's own gradient.
 * The mesh is clipped just under the skin, so the hairline is a smooth open border that the
 * reduction keeps. Everything is in unit head-box space, so one piece
 * fits both bodies; the layout comes from a fixed-seed generator, so the build is reproducible.
 */
import { MeshoptSimplifier } from 'meshoptimizer';
import type { Piece, Vec3 } from './player-bodies';
import {
  blurField,
  catmullRom,
  fieldNormal,
  fillUnknown,
  type Grid,
  projectToSurface,
  sampleField,
  signedField,
} from './head-sculpt';
import { type CardPiece, type Envelope, flowAt, rng } from './hair-cards';
import { withHairFlow } from './hair-shells';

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
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const RAD = Math.PI / 180;

/** Polynomial smooth minimum: `min(a, b)` with the corner rounded over `k`. */
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}

/** Polynomial smooth maximum. */
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

/** A field's zero level as a triangle mesh (surface nets: one vertex per crossing cell). */
export function surfaceNets(
  field: Float32Array,
  grid: Grid,
): { positions: Float32Array; indices: Uint32Array } {
  const [nx, ny, nz] = grid.dims;
  const { min, cell } = grid;
  const id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const vertexOf = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cid = (i: number, j: number, k: number) => i + (nx - 1) * (j + (ny - 1) * k);
  const positions: number[] = [];
  const corners = [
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
  const v = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          const [a, b, d] = corners[c]!;
          v[c] = field[id(i + a, j + b, k + d)]!;
          if (v[c]! < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        for (const [a, b] of edges) {
          const va = v[a]!;
          const vb = v[b]!;
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          const ca = corners[a]!;
          const cb = corners[b]!;
          sx += lerp(ca[0], cb[0], t);
          sy += lerp(ca[1], cb[1], t);
          sz += lerp(ca[2], cb[2], t);
          n++;
        }
        vertexOf[cid(i, j, k)] = positions.length / 3;
        positions.push(
          min[0] + (i + sx / n) * cell,
          min[1] + (j + sy / n) * cell,
          min[2] + (k + sz / n) * cell,
        );
      }
    }
  }
  const indices: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) indices.push(a, c, b, a, d, c);
    else indices.push(a, b, c, a, c, d);
  };
  // One quad per grid edge with a sign change, joining the four cells around it.
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = field[id(i, j, k)]! < 0;
        if (a === field[id(i + 1, j, k)]! < 0) continue;
        quad(
          vertexOf[cid(i, j - 1, k - 1)]!,
          vertexOf[cid(i, j, k - 1)]!,
          vertexOf[cid(i, j, k)]!,
          vertexOf[cid(i, j - 1, k)]!,
          !a,
        );
      }
    }
  }
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const a = field[id(i, j, k)]! < 0;
        if (a === field[id(i, j + 1, k)]! < 0) continue;
        quad(
          vertexOf[cid(i - 1, j, k - 1)]!,
          vertexOf[cid(i - 1, j, k)]!,
          vertexOf[cid(i, j, k)]!,
          vertexOf[cid(i, j, k - 1)]!,
          !a,
        );
      }
    }
  }
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const a = field[id(i, j, k)]! < 0;
        if (a === field[id(i, j, k + 1)]! < 0) continue;
        quad(
          vertexOf[cid(i - 1, j - 1, k)]!,
          vertexOf[cid(i, j - 1, k)]!,
          vertexOf[cid(i, j, k)]!,
          vertexOf[cid(i - 1, j, k)]!,
          !a,
        );
      }
    }
  }
  // Wind every triangle to face out (the field grows outward).
  const P = Float32Array.from(positions);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((o) => {
      const v = indices[t + o]!;
      return [P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!] as Vec3;
    }) as [Vec3, Vec3, Vec3];
    const centre = scale(add(add(a, b), c), 1 / 3);
    if (dot(cross(sub(b, a), sub(c, a)), fieldNormal(field, grid, centre)) < 0) {
      const swap = indices[t + 1]!;
      indices[t + 1] = indices[t + 2]!;
      indices[t + 2] = swap;
    }
  }
  return { positions: P, indices: Uint32Array.from(indices) };
}

/** A field sampled (trilinear, clamped) at every node of another grid. */
export function resample(field: Float32Array, from: Grid, to: Grid): Float32Array {
  const [nx, ny, nz] = to.dims;
  const [fx, fy, fz] = from.dims;
  const out = new Float32Array(nx * ny * nz);
  const coord = (a: number, n: number, dim: number) => {
    const g = Math.min(
      dim - 1.001,
      Math.max(0, (to.min[a]! + n * to.cell - from.min[a]!) / from.cell),
    );
    return [Math.floor(g), g - Math.floor(g)] as const;
  };
  const xs = Array.from({ length: nx }, (_, i) => coord(0, i, fx));
  const ys = Array.from({ length: ny }, (_, j) => coord(1, j, fy));
  const zs = Array.from({ length: nz }, (_, k) => coord(2, k, fz));
  let idx = 0;
  for (let k = 0; k < nz; k++) {
    const [k0, tz] = zs[k]!;
    for (let j = 0; j < ny; j++) {
      const [j0, ty] = ys[j]!;
      const base00 = fx * (j0 + fy * k0);
      const base10 = base00 + fx;
      const base01 = base00 + fx * fy;
      const base11 = base01 + fx;
      for (let i = 0; i < nx; i++, idx++) {
        const [i0, tx] = xs[i]!;
        const lerpX = (b: number) => field[b + i0]! * (1 - tx) + field[b + i0 + 1]! * tx;
        out[idx] =
          (lerpX(base00) * (1 - ty) + lerpX(base10) * ty) * (1 - tz) +
          (lerpX(base01) * (1 - ty) + lerpX(base11) * ty) * tz;
      }
    }
  }
  return out;
}

/** A grid spanning `lo`..`hi` with cells of `cell`. */
function gridBetween(lo: Vec3, hi: Vec3, cell: number): Grid {
  return {
    min: lo,
    cell,
    dims: [0, 1, 2].map((a) => Math.ceil((hi[a]! - lo[a]!) / cell) + 1) as [number, number, number],
  };
}

/**
 * The heads' signed distance (positive outside): the union of every body's sculpted skin, so
 * hair tucks into whichever head wears it. Known throughout (the inside filled by
 * `fillUnknown`) and blurred a little.
 */
export class Skull {
  readonly field: Float32Array;
  readonly grid: Grid;

  constructor(heads: readonly Piece[], cell = 0.01, band = 0.16) {
    const lo: Vec3 = [-0.9, -1.2, -0.9];
    const hi: Vec3 = [0.9, 0.8, 0.9];
    this.grid = gridBetween(lo, hi, cell);
    this.field = new Float32Array(this.grid.dims[0] * this.grid.dims[1] * this.grid.dims[2]).fill(
      Infinity,
    );
    for (const head of heads) {
      const f = signedField(head, this.grid, band);
      fillUnknown(f, this.grid, band, () => false);
      for (let i = 0; i < f.length; i++) this.field[i] = Math.min(this.field[i]!, f[i]!);
    }
    blurField(this.field, this.grid, 1);
  }

  distance(p: Vec3): number {
    return sampleField(this.field, this.grid, p);
  }

  normal(p: Vec3): Vec3 {
    return fieldNormal(this.field, this.grid, p);
  }

  /**
   * The point `height` above the skin at an azimuth (degrees) and height `y`: where a level ray
   * out from the skull's axis meets the skin, then out along the skin's normal.
   */
  at(azimuth: number, y: number, height: number): Vec3 {
    const dir: Vec3 = [Math.sin(azimuth * RAD), 0, Math.cos(azimuth * RAD)];
    const point = (r: number): Vec3 => [
      SKULL_MIDDLE[0] + dir[0] * r,
      y,
      SKULL_MIDDLE[2] + dir[2] * r,
    ];
    let lo = 0;
    let hi = 0.9;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (this.distance(point(mid)) < 0) lo = mid;
      else hi = mid;
    }
    const p = point(lo);
    return add(p, scale(this.normal(p), height));
  }
}

/** The middle of the skull in unit head-box space (azimuths are measured around it). */
const SKULL_MIDDLE: Vec3 = [0, -0.05, -0.02];

/** One sculpted lock, in scalp coordinates (azimuth in degrees, heights in the unit head box). */
export interface LockSpec {
  /** Root on the scalp: [azimuth, y]. */
  root: [number, number];
  /** Tip: [azimuth, y]. */
  tip: [number, number];
  /** How far the lock bows sideways (degrees of azimuth at its middle). */
  bow: number;
  /** Height of its middle above the skin. */
  lift: number;
  /** Half-width at its widest. */
  width: number;
  /** Half-thickness at its widest (normal to the skin). */
  thick: number;
}

/** The hair's clumps and grooves (agent's choice, issue #151), in unit head-box units. */
export interface ClumpOptions {
  count: number;
  /** Half-width of a clump, from..to. */
  width: [number, number];
  /** Length along the flow, from..to. */
  length: [number, number];
  /** How deep the grooves between clumps sink. */
  groove: number;
  /** How strongly gravity bends the flow. */
  gravity: number;
}

/** Heights by |azimuth|: [azimuth in degrees, y] keys, azimuths increasing. */
export type Keys = readonly (readonly [number, number])[];

/** A scalp style's sculpt (agent's choice, issue #151). */
export interface SculptStyle {
  /**
   * Hairline height by |azimuth| (degrees): [azimuth, y] keys, interpolated smoothly. Above it a
   * layer of hair (`SCULPT.cap` thick) covers the scalp; below it the hair tucks into the skin.
   */
  hairline: Keys;
  /**
   * Where the style's own volume is taken off the face (same keys): it hangs freely elsewhere
   * (long hair over the ears and down the back).
   */
  faceline: Keys;
  clumps: ClumpOptions;
  locks: readonly LockSpec[];
  /** A gathered tail (a ponytail), sculpted in place of the source volume's own. */
  tail?: TailSpec;
  /** A softly scalloped front edge: rounded locks along the hairline (see `ScallopSpec`). */
  scallop?: ScallopSpec;
  /**
   * How far the style's own volume may stand off the skin: anything further is trimmed away
   * (smoothly), so a sculpted `tail` replaces the source's thin one.
   */
  reach?: number;
  seed: number;
}

/**
 * A softly scalloped hairline (agent's choice, issue #151): rounded locks lie over the forehead,
 * so the edge is a gentle wave of lobes, each a smooth bump, overlapping so the notches between
 * them stay rounded (no points, no sawtooth).
 */
export interface ScallopSpec {
  /** Signed azimuths (degrees) of the first and last lobe's middles. */
  from: number;
  to: number;
  count: number;
  /** How far each lobe hangs below the hairline (unit head box). */
  depth: number;
  seed: number;
}

/** The scallop's drop below the hairline at a signed azimuth (0 outside its lobes). */
export function scallopAt(spec: ScallopSpec | undefined, azimuth: number): number {
  if (!spec) return 0;
  const random = rng(spec.seed);
  const step = spec.count > 1 ? (spec.to - spec.from) / (spec.count - 1) : 20;
  const half = step * 0.8;
  let drop = 0;
  for (let i = 0; i < spec.count; i++) {
    const centre = spec.from + step * i + (random() - 0.5) * step * 0.2;
    const size = 0.8 + 0.4 * random();
    const x = (azimuth - centre) / (half * size);
    if (Math.abs(x) < 1) drop += spec.depth * size * (1 - x * x) ** 2;
  }
  return drop;
}

/**
 * A gathered tail (agent's choice, issue #151): a few strands, smooth-joined so soft grooves
 * run between them, swept from a tie on the scalp along a gentle S-curve and tapering to a
 * rounded tip.
 */
export interface TailSpec {
  /** The tie on the scalp: [azimuth, y]. */
  tie: [number, number];
  /** The spine after the tie, as offsets from it (unit head box), root to tip. */
  path: readonly Vec3[];
  /** Strands across the tail, and how far apart their middles sit. */
  strands: number;
  spread: number;
  /** Each strand's half-width and half-thickness at its widest. */
  width: number;
  thick: number;
}

/** A tail's strand spines (see `TailSpec`). */
export function tailSpines(skull: Skull, spec: TailSpec, samples = 32): Spine[] {
  const tie = skull.at(spec.tie[0], spec.tie[1], 0);
  const keys = [tie, ...spec.path.map((d) => add(tie, d))];
  const centre = catmullRom(keys, samples);
  const n = centre.length;
  const tangent = (i: number) =>
    norm(sub(centre[Math.min(n - 1, i + 1)]!, centre[Math.max(0, i - 1)]!));
  return Array.from({ length: spec.strands }, (_, k) => {
    const across = spec.strands === 1 ? 0 : k / (spec.strands - 1) - 0.5;
    const points: Vec3[] = [];
    const up: Vec3[] = [];
    const a: number[] = [];
    const b: number[] = [];
    centre.forEach((c, i) => {
      const t = i / (n - 1);
      const side = norm(cross(tangent(i), [0, 0, 1]));
      const o = across * spec.spread * 2 * lockTaper(t);
      points.push(add(c, scale(side, o)));
      up.push(norm(cross(side, tangent(i))));
      a.push(Math.max(0.016, spec.width * lockTaper(t)));
      b.push(Math.max(0.014, spec.thick * lockTaper(t)));
    });
    return { points, up, a, b };
  });
}

/** The sculpt's shared settings (agent's choice, issue #151), in unit head-box units. */
export const SCULPT = {
  /** Field resolution. */
  cell: 0.0075,
  /** The hair layer over the scalp (above the hairline). */
  cap: 0.04,
  /** Blur of the style's envelope, in cells: its lumps go, its form stays. */
  envelopeBlur: 8,
  /** The hair is a shell: its inner wall lies this far inside the skin... */
  inner: 0.075,
  /**
   * The mesh is clipped where it comes this close to the skin: its border is the hairline. Just
   * above the skin, so the edge seen is the border itself (smooth), not where the hair crosses
   * the skin's own, larger triangles (straight runs between their edges).
   */
  clip: 0.002,
  /** How far from the skin the hairline cutter reaches. */
  reach: 0.22,
  /** The cutter's lean: the hair meets the skin at about this angle (degrees). */
  tuckAngle: 50,
  /** Smooth-join radii: envelope and cap, the core, the hairline cut, the locks. */
  kMass: 0.04,
  kCut: 0.045,
  kLock: 0.03,
  /** Final blur of the whole field, in cells. */
  blur: 3,
  /** The shading normals' field: blurred this much more (cells), sampled this far apart. */
  normalBlur: 2,
  normalSpan: 1.5,
  /**
   * How far (relative to the hair's size) the first reduction pass may move the hairline
   * border: about 0.4 mm, invisible, but enough to thin its straighter runs.
   */
  borderError: 0.0015,
};

/** Painted clump colour (agent's choice, issue #151): brightness and warmth spread per clump. */
export const CLUMP_PAINT = { value: 0.16, warmth: 0.06 };

/** Contact occlusion baked into the hair where it meets the scalp: its depth and reach. */
export const CONTACT_AO = { floor: 0.5, reach: 0.06 };

/** The hairline height at an azimuth (degrees, either side): smooth interpolation of the keys. */
export function hairlineAt(keys: Keys, azimuth: number): number {
  const a = Math.abs(azimuth);
  if (a <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i++) {
    const [a1, y1] = keys[i]!;
    const [a0, y0] = keys[i - 1]!;
    if (a <= a1) {
      const t = (a - a0) / (a1 - a0);
      return lerp(y0, y1, t * t * (3 - 2 * t));
    }
  }
  return keys[keys.length - 1]![1];
}

/** Ellipsoid distance (Quilez's approximation: exact on the surface, close near it). */
function ellipsoid(x: number, y: number, z: number, a: number, b: number, c: number): number {
  const k0 = Math.hypot(x / a, y / b, z / c);
  const k1 = Math.hypot(x / (a * a), y / (b * b), z / (c * c));
  return k1 > 0 ? (k0 * (k0 - 1)) / k1 : -Math.min(a, b, c);
}

/** A lock's width along it (0 root .. 1 tip): full early, then tapering to a rounded tip. */
export const lockTaper = (t: number) => Math.min(1, 0.6 + 2 * t) * Math.pow(1 - t, 0.55);

/**
 * A fringe lock's width along it (0 root .. 1 tip): broad almost to the end, closing in a round
 * lobe (with its rounded cap), never a point.
 */
export const lockWidth = (t: number) =>
  Math.min(1, 0.7 + 1.5 * t) * (0.5 + 0.5 * Math.sqrt(1 - t * t));

interface Spine {
  points: Vec3[];
  /** Normal to the skin (the section's thin axis) at each point. */
  up: Vec3[];
  /** Half-width and half-thickness at each point. */
  a: number[];
  b: number[];
  /** Close the tip with a cap as long as the lock is wide (a round lobe), not a flat one. */
  roundTip?: boolean;
}

/** A lock's spine over the skull: root under the mass, its middle lifted, tip near the skin. */
export function lockSpine(skull: Skull, spec: LockSpec, samples = 28): Spine {
  const keys = [0, 0.3, 0.65, 1].map((t) => {
    const az = lerp(spec.root[0], spec.tip[0], t) + spec.bow * Math.sin(Math.PI * t);
    const y = lerp(spec.root[1], spec.tip[1], t);
    const height =
      t === 0 ? -0.01 : t === 1 ? spec.thick * 0.6 + 0.004 : spec.lift * (t < 0.5 ? 0.85 : 1);
    return skull.at(az, y, height);
  });
  const trimmed = catmullRom(keys, samples);
  const up = trimmed.map((p) => skull.normal(p));
  const a = trimmed.map((_, i) => Math.max(0.02, spec.width * lockWidth(i / (trimmed.length - 1))));
  const b = trimmed.map((_, i) =>
    Math.max(0.016, spec.thick * lockTaper(i / (trimmed.length - 1))),
  );
  return { points: trimmed, up, a, b, roundTip: true };
}

/**
 * Splat a spine's tube into `out` (min-combined): an elliptical section (half-width `a` across,
 * half-thickness `b` along `up`) swept along the spine, closed by rounded ends.
 */
function splatSpine(out: Float32Array, grid: Grid, spine: Spine): void {
  const [nx, ny] = grid.dims;
  const { min, cell } = grid;
  for (let s = 0; s < spine.points.length - 1; s++) {
    const p0 = spine.points[s]!;
    const p1 = spine.points[s + 1]!;
    const seg = sub(p1, p0);
    const segLen = len(seg) || 1e-6;
    const t = scale(seg, 1 / segLen);
    const reach = Math.max(spine.a[s]!, spine.a[s + 1]!) * 1.6 + 0.04;
    const lo = [0, 1, 2].map((x) =>
      Math.max(0, Math.floor((Math.min(p0[x]!, p1[x]!) - reach - min[x]!) / cell)),
    );
    const hi = [0, 1, 2].map((x) =>
      Math.min(grid.dims[x]! - 1, Math.ceil((Math.max(p0[x]!, p1[x]!) + reach - min[x]!) / cell)),
    );
    const isLast = s === spine.points.length - 2;
    for (let k = lo[2]!; k <= hi[2]!; k++) {
      for (let j = lo[1]!; j <= hi[1]!; j++) {
        for (let i = lo[0]!; i <= hi[0]!; i++) {
          const p: Vec3 = [min[0] + i * cell, min[1] + j * cell, min[2] + k * cell];
          const d = sub(p, p0);
          const along = dot(d, t);
          // Past either end, each segment closes with a rounded cap, so joints overlap with
          // no gap on the outside of a bend (a gap there shows as a bead).
          const u = clamp01(along / segLen);
          const centre = add(p0, scale(seg, u));
          const up0 = spine.up[s]!;
          const up1 = spine.up[s + 1]!;
          let up = norm(add(scale(up0, 1 - u), scale(up1, u)));
          up = norm(sub(up, scale(t, dot(up, t))));
          const side = cross(t, up);
          const r = sub(p, centre);
          const a = lerp(spine.a[s]!, spine.a[s + 1]!, u);
          const b = lerp(spine.b[s]!, spine.b[s + 1]!, u);
          const over = along < 0 ? along : along > segLen ? along - segLen : 0;
          const tip = isLast && over > 0 && !spine.roundTip ? b : a;
          const dist = ellipsoid(dot(r, side), dot(r, up), over, a, b, tip);
          const idx = i + nx * (j + ny * k);
          if (dist < out[idx]!) out[idx] = dist;
        }
      }
    }
  }
}

/** A smooth surface given by a field on a grid: projection and normals. */
class FieldSurface {
  readonly field: Float32Array;
  readonly grid: Grid;

  constructor(field: Float32Array, grid: Grid) {
    this.field = field;
    this.grid = grid;
  }

  closest(p: Vec3): { point: Vec3; normal: Vec3 } {
    const point = projectToSurface(this.field, this.grid, p);
    return { point, normal: fieldNormal(this.field, this.grid, point) };
  }
}

/** A clump's path over the mass, following the flow, with its half-width along it. */
function clumpPath(
  surface: FieldSurface,
  start: Vec3,
  length: number,
  width: number,
  gravity: number,
  random: () => number,
): { points: Vec3[]; widths: number[] } {
  const step = 0.02;
  const points: Vec3[] = [];
  let p = start;
  let turn = (random() - 0.5) * 0.5;
  for (let travelled = 0; travelled <= length; travelled += step) {
    points.push(p);
    const n = surface.closest(p).normal;
    let dir = flowAt(p, n, gravity);
    turn += (random() - 0.5) * 0.15;
    dir = norm(add(dir, scale(norm(cross(n, dir)), turn * 0.3)));
    p = surface.closest(add(p, scale(dir, step))).point;
  }
  const widths = points.map((_, i) => width * (1 - 0.55 * (i / (points.length - 1)) ** 2));
  return { points, widths };
}

/**
 * The cutter that takes hair off the face below a hairline: negative inside (the face, near
 * the skin). Its wall leans back over the hair by the tuck angle.
 */
function cutterAt(
  line: (azimuth: number) => number,
  p: Vec3,
  s: number,
  opts: typeof SCULPT,
): number {
  const azimuth = Math.atan2(p[0] - SKULL_MIDDLE[0], p[2] - SKULL_MIDDLE[2]) / RAD;
  const h = line(azimuth);
  // Distance across the hairline, roughly perpendicular to it (azimuth as arc on the skull).
  const slope = (line(azimuth + 1) - line(azimuth - 1)) / (2 * 0.45 * RAD);
  const above = (p[1] - h) / Math.sqrt(1 + slope * slope);
  return Math.max(s - opts.reach, above - s / Math.tan(opts.tuckAngle * RAD));
}

/** Sculpt one scalp style: the mesh (flow UVs, no edge cut). */
export async function sculptHair(
  envelope: Envelope,
  skull: Skull,
  style: SculptStyle,
  triangles: number,
  opts = SCULPT,
): Promise<CardPiece> {
  const random = rng(style.seed);

  // Locks first: the grid must hold them too.
  const spines = [
    ...style.locks.map((spec) => lockSpine(skull, spec)),
    ...(style.tail ? tailSpines(skull, style.tail) : []),
  ];
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  const grow = (p: Vec3, r: number) => {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a]!, p[a]! - r);
      hi[a] = Math.max(hi[a]!, p[a]! + r);
    }
  };
  {
    const eg = envelope.grid;
    for (let k = 0; k < eg.dims[2]; k++) {
      for (let j = 0; j < eg.dims[1]; j++) {
        for (let i = 0; i < eg.dims[0]; i++) {
          if (envelope.field[i + eg.dims[0] * (j + eg.dims[1] * k)]! < 0) {
            grow([eg.min[0] + i * eg.cell, eg.min[1] + j * eg.cell, eg.min[2] + k * eg.cell], 0.06);
          }
        }
      }
    }
  }
  for (const s of spines) for (const p of s.points) grow(p, 0.08);
  // The scalp, for the cap.
  grow([0, 0.55, 0], 0.06);
  grow([0.55, -0.1, 0.5], 0.02);
  grow([-0.55, -0.1, -0.6], 0.02);
  for (let a = 0; a < 3; a++) {
    lo[a] = Math.max(lo[a]!, skull.grid.min[a]!);
    hi[a] = Math.min(hi[a]!, skull.grid.min[a]! + (skull.grid.dims[a]! - 1) * skull.grid.cell);
  }
  const grid = gridBetween(lo, hi, opts.cell);
  const [nx, ny, nz] = grid.dims;
  const count = nx * ny * nz;
  const pos = (idx: number): Vec3 => [
    grid.min[0] + (idx % nx) * grid.cell,
    grid.min[1] + (Math.floor(idx / nx) % ny) * grid.cell,
    grid.min[2] + Math.floor(idx / (nx * ny)) * grid.cell,
  ];

  // The mass before grooves: the style's envelope (smoothed, off the face) and a layer over
  // the scalp above the hairline, tucked into the skin there.
  const skin = resample(skull.field, skull.grid, grid);
  const env = resample(envelope.field, envelope.grid, grid);
  blurField(env, grid, opts.envelopeBlur);
  const mass0 = new Float32Array(count);
  const faceline = (az: number) => hairlineAt(style.faceline, az) - scallopAt(style.scallop, az);
  const hairline = (az: number) => hairlineAt(style.hairline, az) - scallopAt(style.scallop, az);
  for (let idx = 0; idx < count; idx++) {
    const p = pos(idx);
    const s = skin[idx]!;
    let own = smax(env[idx]!, -cutterAt(faceline, p, s, opts), opts.kCut);
    if (style.reach !== undefined) own = smax(own, s - style.reach, opts.kCut);
    const cap = smax(s - opts.cap, -cutterAt(hairline, p, s, opts), opts.kCut);
    mass0[idx] = smin(own, cap, opts.kMass);
  }

  // Clumps over the mass: normalized distance to the nearest clump's path (1 at its edge).
  const surface = new FieldSurface(mass0, grid);
  const band: number[] = [];
  for (let idx = 0; idx < count; idx++) {
    if (Math.abs(mass0[idx]!) < grid.cell * 0.5 && skin[idx]! > 0.01) band.push(idx);
  }
  const clumpQ = new Float32Array(count).fill(9);
  // Which clump is nearest (painted colour per clump, below).
  const clumpOf = new Int16Array(count).fill(-1);
  const roots: Vec3[] = [];
  for (let c = 0; c < style.clumps.count; c++) {
    let best: Vec3 | null = null;
    let bestGap = -1;
    for (let tries = 0; tries < 10; tries++) {
      const cand = pos(band[Math.floor(random() * band.length)]!);
      const gap = roots.reduce((m, r) => Math.min(m, len(sub(r, cand))), Infinity);
      if (gap > bestGap) {
        best = cand;
        bestGap = gap;
      }
    }
    roots.push(best!);
  }
  const paint = roots.map(() => [random() * 2 - 1, random() * 2 - 1] as const);
  for (const [c, root] of roots.entries()) {
    const [w0, w1] = style.clumps.width;
    const [l0, l1] = style.clumps.length;
    const width = lerp(w0, w1, random());
    const path = clumpPath(
      surface,
      root,
      lerp(l0, l1, random()),
      width,
      style.clumps.gravity,
      random,
    );
    for (let s = 0; s < path.points.length - 1; s++) {
      const p0 = path.points[s]!;
      const p1 = path.points[s + 1]!;
      const seg = sub(p1, p0);
      const segLen2 = dot(seg, seg) || 1e-9;
      const reach = width * 1.3;
      const lo2 = [0, 1, 2].map((x) =>
        Math.max(0, Math.floor((Math.min(p0[x]!, p1[x]!) - reach - grid.min[x]!) / grid.cell)),
      );
      const hi2 = [0, 1, 2].map((x) =>
        Math.min(
          grid.dims[x]! - 1,
          Math.ceil((Math.max(p0[x]!, p1[x]!) + reach - grid.min[x]!) / grid.cell),
        ),
      );
      for (let k = lo2[2]!; k <= hi2[2]!; k++) {
        for (let j = lo2[1]!; j <= hi2[1]!; j++) {
          for (let i = lo2[0]!; i <= hi2[0]!; i++) {
            const idx = i + nx * (j + ny * k);
            if (Math.abs(mass0[idx]!) > 0.05) continue;
            const p = pos(idx);
            const u = clamp01(dot(sub(p, p0), seg) / segLen2);
            const d = len(sub(p, add(p0, scale(seg, u))));
            const w = lerp(path.widths[s]!, path.widths[s + 1]!, u);
            const q = d / w;
            if (q < clumpQ[idx]!) {
              clumpQ[idx] = q;
              clumpOf[idx] = c;
            }
          }
        }
      }
    }
  }

  // Locks.
  const lockField = new Float32Array(count).fill(1);
  for (const s of spines) splatSpine(lockField, grid, s);
  // A light blur of its own rounds each lock's section and tip (the mass's blur comes first).
  blurField(lockField, grid, 1);

  // The solid: the grooved mass as a shell (nothing deeper than `inner` inside the head; that
  // wall is dropped below), blurred so no crease survives, then the locks blended in (after
  // the blur, which would thin them away).
  const field = new Float32Array(count);
  const groove = new Float32Array(count);
  for (let idx = 0; idx < count; idx++) {
    const q = clumpQ[idx]!;
    const bulge = q < 1 ? (1 - q * q) ** 2 : 0;
    groove[idx] = 1 - bulge;
    const mass = mass0[idx]! + style.clumps.groove * (1 - bulge);
    field[idx] = smax(mass, -(skin[idx]! + opts.inner), 0.02);
  }
  blurField(field, grid, opts.blur);
  for (let idx = 0; idx < count; idx++) field[idx] = smin(field[idx]!, lockField[idx]!, opts.kLock);

  // Mesh, project onto the level, then clip at the skin: everything a little under it is cut
  // away along a smooth line (triangles split exactly at that level), so the hairline is an
  // open border the reduction keeps whole, not a crossing of large triangles (a polygon).
  const nets = surfaceNets(field, grid);
  for (let v = 0; v < nets.positions.length / 3; v++) {
    const p: Vec3 = [
      nets.positions[v * 3]!,
      nets.positions[v * 3 + 1]!,
      nets.positions[v * 3 + 2]!,
    ];
    nets.positions.set(projectToSurface(field, grid, p), v * 3);
  }
  const clipped = clipBelow(nets.positions, nets.indices, (p) => skull.distance(p) - opts.clip);
  const P = clipped.positions;
  const kept = Array.from(clipped.indices);
  const solid = dropIslands(kept, ISLAND_SHARE);

  // Shading normals: the gradient of a lightly smoothed copy of the field, over a few cells, so
  // they turn smoothly across the reduced mesh's large triangles (a trilinear field's gradient
  // over one cell jumps at every cell face: fine ridges in the sheen). They also guide the
  // reduction (grooves and lock edges keep vertices).
  const shading = field.slice();
  blurField(shading, grid, opts.normalBlur);
  const normalsDense = new Float32Array(P.length);
  for (let v = 0; v < P.length / 3; v++) {
    const p: Vec3 = [P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!];
    normalsDense.set(smoothGradient(shading, grid, p, opts.normalSpan), v * 3);
  }
  await MeshoptSimplifier.ready;
  // First thin the dense hairline border (a vertex per grid cell) wherever that stays within a
  // fraction of a millimetre of it, so the budget below goes to the hair's surface, not to its
  // edge: with the border locked, it took about half the vertices and the silhouette faceted.
  const [thinned] = MeshoptSimplifier.simplifyWithAttributes(
    Uint32Array.from(solid),
    P,
    3,
    normalsDense,
    3,
    [0.5, 0.5, 0.5],
    null,
    0,
    opts.borderError,
    [],
  );
  const [reduced] = MeshoptSimplifier.simplifyWithAttributes(
    thinned,
    P,
    3,
    normalsDense,
    3,
    [0.5, 0.5, 0.5],
    null,
    triangles * 3,
    0.02,
    ['LockBorder'],
  );
  // Compact.
  const remap = new Map<number, number>();
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (const v of reduced) {
    let n = remap.get(v);
    if (n === undefined) {
      n = positions.length / 3;
      remap.set(v, n);
      positions.push(P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!);
      normals.push(normalsDense[v * 3]!, normalsDense[v * 3 + 1]!, normalsDense[v * 3 + 2]!);
    }
    indices.push(n);
  }
  const piece: Piece = {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    indices: Uint32Array.from(indices),
  };
  const flowing = withHairFlow(piece, SCULPT_REPEAT);
  const vertices = flowing.positions.length / 3;
  const colors = new Float32Array(vertices * 3);
  for (let v = 0; v < vertices; v++) {
    const p: Vec3 = [
      flowing.positions[v * 3]!,
      flowing.positions[v * 3 + 1]!,
      flowing.positions[v * 3 + 2]!,
    ];
    // Grooves and roots (near the skin) sit deeper in the hair: darker; where the hair meets
    // the scalp it is occluded most, so it sits on the head. Locks are lit.
    const inLock = smoothstepRange(0.01, -0.005, sampleField(lockField, grid, p));
    const g = sampleField(groove, grid, p) * (1 - inLock);
    const root = smoothstepRange(0, CONTACT_AO.reach, skull.distance(p));
    const shade = lerp(CONTACT_AO.floor, 1, Math.sqrt(root)) * (1 - 0.22 * g);
    // Painted clumps: each a little lighter or darker, warmer or cooler, fading out to its edge.
    const at = nearestIndex(grid, p);
    const c = clumpOf[at]!;
    const weight = c >= 0 ? smoothstepRange(1.2, 0.3, clumpQ[at]!) : 0;
    const [tone, warm] = c >= 0 ? paint[c]! : [0, 0];
    const k = shade * (1 + CLUMP_PAINT.value * tone * weight);
    const w = CLUMP_PAINT.warmth * warm * weight;
    colors.set([k * (1 + w), k, k * (1 - w)], v * 3);
  }
  return {
    positions: flowing.positions,
    normals: flowing.normals,
    indices: flowing.indices,
    uvs: flowing.uvs,
    uv1: new Float32Array(vertices * 2),
    colors,
    tangents: flowTangents(flowing.positions, flowing.normals, flowing.uvs, flowing.indices),
  };
}

/**
 * Per-vertex strand directions (xyz, w = 1): the surface direction in which the flow coordinate v
 * grows, averaged over a vertex's triangles (weighted by area) and kept tangent to its normal.
 */
export function flowTangents(
  positions: Float32Array,
  normals: Float32Array,
  uvs: Float32Array,
  indices: Uint32Array,
): Float32Array {
  const count = positions.length / 3;
  const sums = new Float64Array(count * 3);
  const at = (i: number): Vec3 => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
    const e1 = sub(at(b), at(a));
    const e2 = sub(at(c), at(a));
    const dv1 = uvs[b * 2 + 1]! - uvs[a * 2 + 1]!;
    const dv2 = uvs[c * 2 + 1]! - uvs[a * 2 + 1]!;
    const n = cross(e1, e2);
    const area2 = dot(n, n);
    if (area2 < 1e-20) continue;
    // Gradient of v over the triangle, scaled by twice its area (so the sum is area-weighted).
    const g = scale(add(scale(cross(n, e1), dv2), scale(cross(e2, n), dv1)), 1 / Math.sqrt(area2));
    for (const v of [a, b, c]) {
      for (let k = 0; k < 3; k++) sums[v * 3 + k]! += g[k]!;
    }
  }
  const out = new Float32Array(count * 4);
  for (let v = 0; v < count; v++) {
    const n: Vec3 = [normals[v * 3]!, normals[v * 3 + 1]!, normals[v * 3 + 2]!];
    let g: Vec3 = [sums[v * 3]!, sums[v * 3 + 1]!, sums[v * 3 + 2]!];
    g = sub(g, scale(n, dot(g, n)));
    const l = len(g);
    if (l < 1e-12) g = norm(cross(n, Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]));
    else g = scale(g, 1 / l);
    out.set([g[0], g[1], g[2], 1], v * 4);
  }
  return out;
}

/**
 * Clip a mesh to where `value` is at least 0: triangles wholly below are dropped, triangles that
 * cross are split at the zero level (new vertices interpolated on their edges, shared between
 * neighbours), so the cut is a smooth border.
 */
export function clipBelow(
  positions: Float32Array,
  indices: Uint32Array,
  value: (p: Vec3) => number,
): { positions: Float32Array; indices: Uint32Array } {
  const at = (v: number): Vec3 => [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!];
  const values = Array.from({ length: positions.length / 3 }, (_, v) => value(at(v)));
  const out = Array.from(positions);
  const cuts = new Map<string, number>();
  const cut = (a: number, b: number): number => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    let v = cuts.get(key);
    if (v === undefined) {
      const t = values[a]! / (values[a]! - values[b]!);
      const pa = at(a);
      const pb = at(b);
      v = out.length / 3;
      out.push(...[0, 1, 2].map((x) => pa[x]! + (pb[x]! - pa[x]!) * t));
      cuts.set(key, v);
    }
    return v;
  };
  const tris: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
    const inside = tri.map((v) => values[v]! >= 0);
    const n = inside.filter(Boolean).length;
    if (n === 3) tris.push(...tri);
    if (n === 0 || n === 3) continue;
    // Rotate so the odd vertex (alone on its side) comes first; winding is kept.
    const odd = inside.findIndex((x) => x === (n === 1));
    const [a, b, c] = [tri[odd]!, tri[(odd + 1) % 3]!, tri[(odd + 2) % 3]!];
    const ab = cut(a, b);
    const ac = cut(a, c);
    if (n === 1) tris.push(a, ab, ac);
    else tris.push(ab, b, c, ab, c, ac);
  }
  return { positions: Float32Array.from(out), indices: Uint32Array.from(tris) };
}

/**
 * Pieces smaller than this share of the triangles are dropped (agent's choice): specks the
 * meshing leaves where a thin part of the source volume broke up.
 */
export const ISLAND_SHARE = 0.01;

/** Keep only the connected pieces of a triangle list with at least `share` of its triangles. */
export function dropIslands(indices: number[], share: number): number[] {
  const parent = new Map<number, number>();
  const find = (v: number): number => {
    let r = v;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    let c = v;
    while (c !== r) {
      const next = parent.get(c)!;
      parent.set(c, r);
      c = next;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (!parent.has(ra)) parent.set(ra, ra);
    if (ra !== rb) parent.set(rb, ra);
  };
  for (let t = 0; t < indices.length; t += 3) {
    union(indices[t]!, indices[t + 1]!);
    union(indices[t]!, indices[t + 2]!);
  }
  const sizes = new Map<number, number>();
  for (let t = 0; t < indices.length; t += 3) {
    const r = find(indices[t]!);
    sizes.set(r, (sizes.get(r) ?? 0) + 1);
  }
  const min = (share * indices.length) / 3;
  const out: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    if (sizes.get(find(indices[t]!))! >= min)
      out.push(indices[t]!, indices[t + 1]!, indices[t + 2]!);
  }
  return out;
}

/** Hair-flow repeat on a sculpted style (agent's choice): broad, painted streaks. */
export const SCULPT_REPEAT = 2;

/** The grid node nearest a point. */
function nearestIndex(grid: Grid, p: Vec3): number {
  const [nx, ny, nz] = grid.dims;
  const c = (a: number, n: number) =>
    Math.min(n - 1, Math.max(0, Math.round((p[a]! - grid.min[a]!) / grid.cell)));
  return c(0, nx) + nx * (c(1, ny) + ny * c(2, nz));
}

/** A field's gradient direction from central differences `span` cells apart. */
function smoothGradient(field: Float32Array, grid: Grid, p: Vec3, span: number): Vec3 {
  const h = grid.cell * span;
  const d = (axis: number) => {
    const a = [...p] as Vec3;
    const b = [...p] as Vec3;
    a[axis]! += h;
    b[axis]! -= h;
    return sampleField(field, grid, a) - sampleField(field, grid, b);
  };
  return norm([d(0), d(1), d(2)]);
}

/** GLSL's smoothstep (edges may run either way). */
function smoothstepRange(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}
