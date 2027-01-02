import { createRng } from '@fch/shared';
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  type Texture,
} from 'three';
import type { Parts } from './parts';

/** The trial's textures, all painted here in code (#315): no files to download. */

const TAU = Math.PI * 2;
type Ctx = CanvasRenderingContext2D;

function canvas(size: number): Ctx {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c.getContext('2d', { willReadFrequently: true })!;
}

const grey = (v: number) => {
  const g = Math.round(Math.min(1, Math.max(0, v)) * 255);
  return `rgb(${g},${g},${g})`;
};

/** One leaf from its stalk at (x, y) along `a`: pointed, a lit half, a shaded half and a rib. */
function leaf(g: Ctx, x: number, y: number, a: number, len: number, wide: number, tone: number) {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  const half = (side: number, v: number) => {
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(len * 0.18, side * wide, len * 0.62, side * wide * 0.95, len, 0);
    g.closePath();
    g.fillStyle = g.strokeStyle = grey(v);
    g.fill();
    g.lineWidth = 1;
    g.stroke();
  };
  half(-1, tone * 1.08);
  half(1, tone * 0.86);
  g.strokeStyle = grey(tone * 1.25);
  g.lineWidth = Math.max(1.5, len * 0.022);
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(len * 0.86, 0);
  g.stroke();
  g.restore();
}

/**
 * A few leafy twigs crossing in a cell: leaves in pairs along each, the back ones dark, the front
 * ones light. No common centre, so a crown of these never reads as rows of rosettes.
 */
function spray(g: Ctx, ox: number, oy: number, s: number, seed: string, len: number) {
  const rng = createRng(seed);
  const twigs = 13;
  for (let k = 0; k < twigs; k++) {
    const depth = k / (twigs - 1);
    const a = k * 2.39996 + rng.float(-0.5, 0.5);
    // Each starts somewhere off the middle and heads outwards, bending as it goes.
    const from = s * rng.float(0.02, 0.17) * (1 - 0.4 * depth);
    const turn = a + rng.float(-0.9, 0.9);
    let x = s / 2 + Math.cos(turn) * from;
    let y = s / 2 + Math.sin(turn) * from;
    let dir = a;
    const reach = s * rng.float(0.2, 0.36) * (1 - 0.35 * depth);
    const pairs = Math.max(3, Math.round(reach / (s * len * 0.42)));
    const bend = rng.float(-0.22, 0.22);
    for (let i = 0; i <= pairs; i++) {
      const t = i / pairs;
      for (const side of i === pairs ? [0] : [-1, 1]) {
        const l = s * len * (1 - 0.3 * t) * rng.float(0.78, 1.15);
        const angle = dir + side * rng.float(0.7, 1.15) * (1 - 0.35 * t);
        const [tx, ty] = [x + Math.cos(angle) * l - s / 2, y + Math.sin(angle) * l - s / 2];
        const over = Math.hypot(tx, ty) / (s * 0.485);
        const fit = over > 1 ? 1 / over : 1;
        leaf(
          g,
          ox + s / 2 + (x - s / 2) * fit,
          oy + s / 2 + (y - s / 2) * fit,
          angle,
          l * fit,
          l * rng.float(0.3, 0.4),
          0.4 + 0.36 * depth + 0.1 * t + rng.float(-0.06, 0.06),
        );
      }
      x += (Math.cos(dir) * reach) / pairs;
      y += (Math.sin(dir) * reach) / pairs;
      dir += bend;
    }
  }
}

/**
 * One spray of a conifer along +x: a bent stem, side twigs of uneven length with gaps between them,
 * and needles in clumps on each. Small and ragged, since a tree carries hundreds.
 */
function bough(g: Ctx, ox: number, oy: number, s: number) {
  const rng = createRng('look-trial/bough');
  const cy = oy + s / 2;
  const stem = (t: number) => cy + s * 0.035 * Math.sin(t * 3.4);
  /** One needle: widest near its foot, and drawn out to a point. */
  const needle = (x: number, y: number, a: number, len: number, tone: number) => {
    const w = s * 0.0033;
    const [ux, uy] = [Math.cos(a), Math.sin(a)];
    g.fillStyle = grey(tone + rng.float(-0.06, 0.1));
    g.beginPath();
    g.moveTo(x - uy * w * 0.6, y + ux * w * 0.6);
    g.lineTo(x + ux * len * 0.4 - uy * w, y + uy * len * 0.4 + ux * w);
    g.lineTo(x + ux * len, y + uy * len);
    g.lineTo(x + ux * len * 0.4 + uy * w, y + uy * len * 0.4 - ux * w);
    g.lineTo(x + uy * w * 0.6, y - ux * w * 0.6);
    g.fill();
  };
  /** Needles set close along both sides of a twig, sweeping forward, more so towards its end. */
  const twig = (x: number, y: number, a: number, len: number, tone: number) => {
    const n = Math.max(5, Math.round(len / (s * 0.0095)));
    const bend = rng.float(-0.25, 0.25);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const dir = a + bend * t;
      const px = x + Math.cos(dir) * len * t;
      const py = y + Math.sin(dir) * len * t;
      const long = s * (0.037 - 0.009 * t);
      for (const j of [-1, 1])
        needle(
          px,
          py,
          dir + j * (0.78 - 0.5 * t) + rng.float(-0.09, 0.09),
          long * rng.float(0.8, 1.12),
          tone + 0.2 * t,
        );
      if (i % 3 === 0 || i === n) needle(px, py, dir, long * 1.1, tone + 0.1 + 0.2 * t);
    }
  };
  for (const [tone, reach] of [
    [0.4, 1],
    [0.58, 0.84],
  ] as const)
    for (let i = 0; i < 11; i++)
      for (const side of [-1, 1]) {
        const t = (i + (side > 0 ? 0.45 : 0) + rng.float(-0.2, 0.2)) / 11;
        const len = s * (0.3 * (1 - t) ** 0.7 + 0.05) * reach * rng.float(0.62, 1.08);
        const x = ox + s * (0.05 + 0.74 * Math.max(0, t));
        twig(x, stem(t), side * rng.float(0.5, 0.82), len, tone + rng.float(-0.06, 0.06));
      }
  twig(ox + s * 0.1, stem(0.1), 0.04, s * 0.76, 0.62);
  g.strokeStyle = grey(0.3);
  g.lineWidth = s * 0.012;
  g.beginPath();
  for (let i = 0; i <= 10; i++) g.lineTo(ox + s * (0.005 + 0.07 * i), stem(i / 10));
  g.stroke();
}

/** Tone of the solid spot, which plain shapes in the leaves' material take theirs from. */
const SOLID_TONE = 0.667;

/**
 * The leaflets of a fern's frond, in shares of its length: how many pairs, where along the rib each
 * sits, how long and half how wide it is, and its outline (along it, across it) from foot to foot.
 * The model near the eye and the picture on the cards further off are both made from these.
 */
export const FROND = {
  pairs: 12,
  at: (k: number) => 0.09 + (0.88 * k) / 11,
  reach: (t: number) =>
    0.235 * Math.sin(Math.PI * Math.min(1, 0.22 + 0.78 * t)) ** 0.9 * (1 - 0.3 * t) + 0.012,
  wide: (long: number) => Math.min(0.036, 0.2 * long + 0.012),
  leaflet: [
    [0, 0],
    [0.34, -1],
    [0.74, -0.72],
    [1, 0],
    [0.7, 0.72],
    [0.3, 1],
  ],
} as const;

/**
 * A fern frond along +x: the same twelve pairs of leaflets as the model near the eye has (`leaflets`
 * in plants), each where that one has it. A picture with more and finer ones had another outline: at
 * three metres a star with sawn edges turned into a fern.
 */
function frond(g: Ctx, ox: number, oy: number, s: number) {
  const cy = oy + s / 2;
  // The card shows the frond's length and 0.27 of it to either side (`fern`).
  const spot = (t: number, w: number): [number, number] => [
    ox + s * Math.min(0.996, 0.008 + 0.984 * t),
    cy + (s * 0.488 * w) / 0.27,
  ];
  for (let i = 0; i < FROND.pairs; i++) {
    const t = FROND.at(i);
    const long = FROND.reach(t);
    const lean = 0.32 + 0.5 * t;
    const wide = FROND.wide(long);
    for (const side of [-1, 1]) {
      const at = (u: number, w: number) =>
        spot(
          t + long * u * (lean + 0.35 * u * u) + w * wide,
          side * (0.004 + long * u * (1 - 0.1 * u)),
        );
      const tone = SOLID_TONE * (1 + 0.2 * t + (side < 0 ? 0.08 : 0));
      const fill = g.createLinearGradient(...at(0, 0), ...at(1, 0));
      fill.addColorStop(0, grey(tone * 0.66));
      fill.addColorStop(0.32, grey(tone * 0.93));
      fill.addColorStop(1, grey(Math.min(1, tone * 1.26)));
      g.fillStyle = fill;
      g.beginPath();
      for (const [u, w] of FROND.leaflet) g.lineTo(...at(u, w));
      g.fill();
    }
  }
  g.fillStyle = grey(SOLID_TONE * 1.35);
  g.beginPath();
  for (const [t, w] of [
    [0, 0.0079],
    [1, 0.0004],
    [1, -0.0004],
    [0, -0.0079],
  ] as const)
    g.lineTo(...spot(t, w));
  g.fill();
}

/** Where each picture sits in the leaf atlas: u, v of its corner; each is half the atlas. */
export const LEAF_CELL = {
  broad: [0, 0.5],
  small: [0.5, 0.5],
  bough: [0, 0],
  frond: [0.5, 0],
} as const;
export type LeafCell = keyof typeof LEAF_CELL;

/**
 * The leaf atlas. RGB is a tone the material multiplies the plant's own colour by; A is the shape.
 * The mip levels are built here so a shrinking card keeps the share of it that is leaf (alpha
 * tested foliage otherwise thins to twigs with distance), and transparent texels take their
 * neighbours' tone, so edges have no dark fringe.
 */
export function leafAtlas(size = 1024): Texture {
  const g = canvas(size);
  const s = size / 2;
  spray(g, 0, 0, s, 'look-trial/broad', 0.155);
  // A solid spot at the first cluster's heart, for shapes that need no cut-out (`SOLID` in plants).
  g.fillStyle = grey(SOLID_TONE);
  g.beginPath();
  g.arc(s / 2, s / 2, 7, 0, TAU);
  g.fill();
  spray(g, s, 0, s, 'look-trial/small', 0.115);
  bough(g, 0, s, s);
  frond(g, s, s, s);
  const base = g.getImageData(0, 0, size, size).data;
  let level = { size, data: new Uint8Array(base.buffer.slice(0)) };
  bleed(level.data, size);
  const cells = size / 2;
  const want = coverage(level.data, size, cells, 1);
  // A cut-out seen from closer than its texels shows them as stairs. With an edge three texels
  // wide the cut runs between them, smooth.
  soften(level.data, size);
  keepCoverage(level.data, size, want);
  const mipmaps = [{ data: level.data, width: size, height: size }];
  while (level.size > 1) {
    const half = level.size / 2;
    const next = new Uint8Array(half * half * 4);
    for (let y = 0; y < half; y++)
      for (let x = 0; x < half; x++)
        for (let c = 0; c < 4; c++) {
          const at = (dx: number, dy: number) =>
            level.data[((y * 2 + dy) * level.size + x * 2 + dx) * 4 + c]!;
          next[(y * half + x) * 4 + c] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1) + 2) >> 2;
        }
    if (half >= 8) keepCoverage(next, half, want);
    level = { size: half, data: next };
    mipmaps.push({ data: next, width: half, height: half });
  }
  // Rows run top-down on a canvas and bottom-up in GL: flip every level once here.
  for (const m of mipmaps) m.data = flip(m.data, m.width);
  const t = new DataTexture(mipmaps[0]!.data, size, size, RGBAFormat);
  t.mipmaps = mipmaps as unknown as typeof t.mipmaps;
  t.generateMipmaps = false;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.colorSpace = NoColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Bends the alpha of each cell of the atlas until the cut leaves the share of it in `want`. */
function keepCoverage(d: Uint8Array, size: number, want: readonly number[]): void {
  const cell = size / 2;
  want.forEach((share, i) => {
    let lo = 0.5;
    let hi = 4;
    for (let k = 0; k < 9; k++) {
      const mid = (lo + hi) / 2;
      if (coverage(d, size, cell, mid)[i]! < share) lo = mid;
      else hi = mid;
    }
    const x0 = (i % 2) * cell;
    const y0 = (i >> 1) * cell;
    for (let y = y0; y < y0 + cell; y++)
      for (let x = x0; x < x0 + cell; x++) {
        const k = (y * size + x) * 4 + 3;
        // Bends the ramp about the cut instead of scaling it: scaling pushes the soft edge to
        // full and leaves steps the size of a texel along every leaf.
        const cut = 127.5 / hi;
        const a = d[k]!;
        d[k] = a < cut ? (a * 127.5) / cut : 127.5 + ((a - cut) * 127.5) / Math.max(1, 255 - cut);
      }
  });
}

/** Spreads the alpha over its neighbours (1-2-1 both ways). */
function soften(d: Uint8Array, w: number): void {
  const row = new Uint8Array(w);
  for (const [along, next] of [
    [1, w],
    [w, 1],
  ] as const)
    for (let r = 0; r < w; r++) {
      for (let i = 0; i < w; i++) row[i] = d[(r * next + i * along) * 4 + 3]!;
      for (let i = 0; i < w; i++)
        d[(r * next + i * along) * 4 + 3] =
          (row[Math.max(0, i - 1)]! + 2 * row[i]! + row[Math.min(w - 1, i + 1)]! + 2) >> 2;
    }
}

function flip(d: Uint8Array, w: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(d.length);
  for (let y = 0; y < w; y++) out.set(d.subarray(y * w * 4, (y + 1) * w * 4), (w - 1 - y) * w * 4);
  return out;
}

function coverage(d: Uint8Array, size: number, cell: number, scale: number): number[] {
  const out = [0, 0, 0, 0];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (d[(y * size + x) * 4 + 3]! * scale > 127)
        out[(x >= cell ? 1 : 0) + (y >= cell ? 2 : 0)]!++;
  return out.map((n) => n / (cell * cell));
}

function bleed(d: Uint8Array, w: number): void {
  // Two sweeps carry the last solid tone across the gaps: cheap, and only ever seen when filtered.
  for (let y = 0; y < w; y++) {
    let v = 150;
    for (const dir of [1, -1])
      for (let i = 0; i < w; i++) {
        const k = (y * w + (dir > 0 ? i : w - 1 - i)) * 4;
        if (d[k + 3]! > 200) v = d[k]!;
        else if (d[k + 3]! < 200) d[k] = d[k + 1] = d[k + 2] = v;
      }
  }
}

// --- Tiling surface detail: R tone, G height, BA the slope (a normal's x and y). -----------------

type Field = (u: number, v: number) => number;

function hash2(x: number, y: number, s: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647 - 58);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const wrap = (i: number, n: number) => ((i % n) + n) % n;

/** Tiling value noise with `nx` by `ny` cells. */
function value(u: number, v: number, nx: number, ny: number, s: number): number {
  const x = u * nx;
  const y = v * ny;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = wrap(xi, nx);
  const y0 = wrap(yi, ny);
  const x1 = x0 + 1 === nx ? 0 : x0 + 1;
  const y1 = y0 + 1 === ny ? 0 : y0 + 1;
  return (
    (hash2(x0, y0, s) * (1 - sx) + hash2(x1, y0, s) * sx) * (1 - sy) +
    (hash2(x0, y1, s) * (1 - sx) + hash2(x1, y1, s) * sx) * sy
  );
}

/** Tiling cells: distance to the nearest point. */
function cell(u: number, v: number, nx: number, ny: number, s: number): number {
  const x = u * nx;
  const y = v * ny;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let best = 81;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cx = wrap(xi + i, nx);
      const cy = wrap(yi + j, ny);
      const dx = xi + i + 0.15 + 0.7 * hash2(cx, cy, s) - x;
      const dy = yi + j + 0.15 + 0.7 * hash2(cx, cy, s + 1) - y;
      best = Math.min(best, dx * dx + dy * dy);
    }
  return Math.sqrt(best);
}
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const step = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** A field that also knows what `base` is there. */
type On = (u: number, v: number, base: number) => number;

/** `base` is worked out once a texel, for both the height and the tone. */
function detail(size: number, slope: number, base: Field, tone: On, height?: On): Texture {
  const h = new Float32Array(size * size);
  const under = new Float64Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [u, v] = [(x + 0.5) / size, (y + 0.5) / size];
      const b = (under[y * size + x] = base(u, v));
      h[y * size + x] = height ? height(u, v, b) : b;
    }
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = (i: number, j: number) =>
        h[((y + j + size) % size) * size + ((x + i + size) % size)]!;
      const k = (y * size + x) * 4;
      d[k] = clamp01(tone((x + 0.5) / size, (y + 0.5) / size, under[y * size + x]!)) * 255;
      d[k + 1] = clamp01(at(0, 0)) * 255;
      d[k + 2] = clamp01(0.5 + (at(-1, 0) - at(1, 0)) * slope) * 255;
      d[k + 3] = clamp01(0.5 + (at(0, -1) - at(0, 1)) * slope) * 255;
    }
  const t = new DataTexture(d, size, size, RGBAFormat);
  tiled(t);
  t.needsUpdate = true;
  return t;
}

function tiled(t: Texture): void {
  t.wrapS = t.wrapT = RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.colorSpace = NoColorSpace;
  t.anisotropy = 8;
}

/** Bark in long, chunky plates with deep cracks between them. */
/**
 * Furrows that run all the way up: `n` of them round the tile, wandering, each opening and closing
 * as it climbs, so neighbours seem to part and join. Lines from the zero of a noise close into
 * loops, which read as contours on a map.
 */
const furrows = (u: number, v: number, n: number, wander: number, seed: number): number => {
  const w =
    u + (value(u, v, 5, 3, seed) - 0.5) * wander + (value(u, v, 19, 9, seed + 1) - 0.5) * 0.03;
  const x = w * n;
  const near = Math.abs(x - Math.round(x));
  const id = ((Math.round(x) % n) + n) % n;
  const open = 0.1 + 0.3 * step(0.25, 0.7, value(id / n, v, n, 5, seed + 2));
  return 1 - step(open * 0.35, open, near);
};

export function barkDetail(): Texture {
  const h: Field = (u, v) => {
    const furrow = Math.max(furrows(u, v, 11, 0.12, 3), 0.55 * furrows(u + 0.03, v, 19, 0.16, 13));
    return (1 - furrow) * (0.66 + 0.34 * value(u, v, 34, 9, 7));
  };
  return detail(512, 2.6, h, (u, v, t) => 0.2 + 0.62 * t + 0.16 * (value(u, v, 5, 3, 21) - 0.5));
}

/** Birch: smooth, pale, with dark sideways scars. */
/** A conifer's bark: fine furrows that run up it, waver, part and join, with a few cross cracks. */
export function plateDetail(): Texture {
  const h: Field = (u, v) => {
    const across =
      (1 - step(0, 0.14, Math.abs(2 * value(u, v, 9, 13, 47) - 1))) *
      step(0.6, 0.75, value(u, v, 8, 6, 49));
    const furrow = Math.max(
      0.9 * furrows(u, v, 17, 0.1, 41),
      0.55 * furrows(u + 0.02, v, 29, 0.13, 53),
      0.45 * across,
    );
    return (1 - furrow) * (0.7 + 0.3 * value(u, v, 48, 9, 45));
  };
  return detail(512, 2, h, (u, v, t) => 0.33 + 0.26 * t + 0.12 * (value(u, v, 9, 5, 51) - 0.5));
}

export function birchDetail(): Texture {
  const scar = (u: number, v: number) => {
    let m = 0;
    for (const [nx, ny, s, w] of [
      [3, 26, 5, 0.16],
      [6, 48, 9, 0.12],
    ] as const) {
      if (hash2(Math.floor(v * ny), 7, s) > 0.45)
        m = Math.max(m, 1 - step(w, w * 2.1, cell(u, v, nx, ny, s)));
    }
    return m;
  };
  return detail(
    512,
    1.1,
    scar,
    (u, v, m) => 0.58 - 0.4 * m + 0.2 * (value(u, v, 5, 14, 8) - 0.5),
    (u, v, m) => 0.8 - 0.4 * m + 0.1 * value(u, v, 6, 24, 3),
  );
}

/** Weathered stone: broad stains, grain, pits, and a few straight cracks with a kink in each. */
export function rockDetail(): Texture {
  const rng = createRng('look-trial/cracks');
  // Most run one way, as stone splits: from, to, and how wide where widest.
  const cracks: [x: number, y: number, x1: number, y1: number, w: number][] = [];
  for (let i = 0; i < 6; i++) {
    let [x, y] = [rng.next(), (i + rng.float(0.1, 0.9)) / 6];
    let a = (i % 3 === 2 ? 1.9 : 0.45) + rng.float(-0.25, 0.25);
    for (let k = 0; k < 3; k++) {
      const l = rng.float(0.1, 0.24);
      const [x1, y1] = [x + Math.cos(a) * l, y + Math.sin(a) * l];
      cracks.push([x, y, x1, y1, 0.0055 * (1 - k * 0.28)]);
      [x, y] = [x1, y1];
      a += rng.float(-0.5, 0.5);
    }
  }
  const crack: Field = (u, v) => {
    let deep = 0;
    for (const [x, y, x1, y1, w] of cracks) {
      const dx = x1 - x;
      const dy = y1 - y;
      for (const a of [-1, 0, 1])
        for (const b of [-1, 0, 1]) {
          const px = u + a - x;
          const py = v + b - y;
          if (px < Math.min(0, dx) - w || px > Math.max(0, dx) + w) continue;
          if (py < Math.min(0, dy) - w || py > Math.max(0, dy) + w) continue;
          const t = clamp01((px * dx + py * dy) / (dx * dx + dy * dy));
          deep = Math.max(deep, 1 - Math.hypot(px - dx * t, py - dy * t) / w);
        }
    }
    return clamp01(deep * 1.6);
  };
  const h: Field = (u, v) => {
    const grain =
      0.4 * value(u, v, 13, 13, 2) + 0.3 * value(u, v, 37, 37, 9) + 0.2 * value(u, v, 90, 90, 12);
    const pit = step(0.72, 0.8, value(u, v, 26, 26, 17));
    return (
      (0.3 + 0.45 * value(u, v, 4, 4, 5) + 0.45 * grain - 0.12 * pit) * (1 - 0.85 * crack(u, v))
    );
  };
  return detail(512, 1.9, h, (u, v, t) => 0.18 + 0.62 * t + 0.12 * (value(u, v, 40, 40, 6) - 0.5));
}

/** Stamp shapes on a wrapping canvas, then read tone and height from it. */
function stamped(size: number, slope: number, paint: (g: Ctx, size: number) => void): Texture {
  const g = canvas(size);
  paint(g, size);
  const src = g.getImageData(0, 0, size, size).data;
  const read = (u: number, v: number) =>
    src[(Math.min(size - 1, (v * size) | 0) * size + Math.min(size - 1, (u * size) | 0)) * 4]! /
    255;
  return detail(size, slope, read, (_u, _v, t) => t);
}
const wrapped = (
  size: number,
  x: number,
  y: number,
  reach: number,
  draw: (x: number, y: number) => void,
) => {
  for (const dx of [-size, 0, size])
    for (const dy of [-size, 0, size])
      if (x + dx > -reach && x + dx < size + reach && y + dy > -reach && y + dy < size + reach)
        draw(x + dx, y + dy);
};

/** How many different boards lie side by side in `grainDetail`. */
export const BOARDS = 4;
/** Sawn boards, their grain along v: each its own, with lines that run round a knot or two. */
export function grainDetail(): Texture {
  const rng = createRng('look-trial/grain');
  const knots = Array.from({ length: BOARDS }, (_, b) =>
    Array.from({ length: b % 2 ? 1 : 2 }, () => [
      rng.float(0.25, 0.75),
      rng.next(),
      rng.float(0.05, 0.1),
    ]),
  );
  // Across a board from 0 to 1, pushed aside by its knots, and how near the nearest one is.
  const lines = (u: number, v: number): [number, number, number] => {
    const b = Math.floor(u * BOARDS);
    let x = u * BOARDS - b;
    let near = 0;
    for (const [kx, ky, r] of knots[b]! as [number, number, number][]) {
      const dy = (v - ky - Math.round(v - ky)) * 7;
      const dx = x - kx;
      const k = Math.exp(-(dx * dx + dy * dy * 0.35) / (r * r * 5));
      x += Math.sign(dx) * 0.16 * k * (1 - Math.min(1, Math.abs(dx) / 0.5));
      near = Math.max(near, 1 - step(r * 0.7, r * 1.1, Math.hypot(dx, dy)));
    }
    return [b, x, near];
  };
  const rings: Field = (u, v) => {
    const [b, x, near] = lines(u, v);
    const bend = 1.5 * (value(u, v, 8, 3, 70 + b) - 0.5) + 0.25 * (value(u, v, 24, 7, 75) - 0.5);
    const ring = 0.5 + 0.5 * Math.sin(TAU * (x * (1.9 + b * 0.55) + bend));
    const fine = value(u, v, 190, 9, 81);
    // Split along the grain here and there.
    const crack =
      (1 - step(0.0, 0.05, Math.abs(value(u, v, 22, 3, 88) - 0.5))) *
      step(0.62, 0.74, value(u, v, 10, 5, 89));
    return clamp01(
      (0.36 + 0.26 * ring ** 1.5 + 0.46 * (fine - 0.3)) * (1 - 0.8 * crack) * (1 - 0.55 * near),
    );
  };
  return detail(
    512,
    0.9,
    rings,
    (u, v, t) => 0.16 + 0.62 * t + 0.16 * (value(u, v, 8, 5, 91) - 0.5),
    (u, v, t) => 0.55 * t + 0.45 * value(u, v, 6, 6, 97),
  );
}

/** Fallen leaves lying over each other. */
export function litterDetail(): Texture {
  return stamped(512, 1.2, (g, size) => {
    const rng = createRng('look-trial/litter');
    g.fillStyle = grey(0.2);
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 420; i++) {
      const a = rng.float(0, TAU);
      const l = rng.float(38, 66);
      const v = 0.26 + 0.5 * (i / 420) + rng.float(-0.1, 0.12);
      wrapped(size, rng.float(0, size), rng.float(0, size), 70, (x, y) => {
        leaf(g, x + 2, y + 4, a, l, l * 0.3, 0.14);
        leaf(g, x, y, a, l, l * 0.3, v);
      });
    }
  });
}

/** Short turf: overlapping strokes, dark between, light on top. */
export function turfDetail(): Texture {
  return stamped(512, 0.9, (g, size) => {
    const rng = createRng('look-trial/turf');
    g.fillStyle = grey(0.24);
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 2600; i++) {
      const a = -Math.PI / 2 + rng.float(-1.1, 1.1);
      const l = rng.float(20, 42);
      const v = 0.26 + 0.44 * (i / 2600) + rng.float(-0.06, 0.08);
      wrapped(size, rng.float(0, size), rng.float(0, size), 44, (x, y) => {
        g.strokeStyle = grey(v);
        g.lineWidth = rng.float(3, 5);
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(
          x + Math.cos(a) * l * 0.5,
          y + Math.sin(a) * l * 0.6,
          x + Math.cos(a) * l * 1.2,
          y + Math.sin(a) * l,
        );
        g.stroke();
      });
    }
  });
}

/** Woven cloth: fine enough to read only up close. */
export function clothDetail(): Texture {
  return detail(
    256,
    0.9,
    (u, v) => {
      const a = Math.sin(u * TAU * 32) * 0.5 + 0.5;
      const b = Math.sin(v * TAU * 32) * 0.5 + 0.5;
      const over = (Math.floor(u * 32) + Math.floor(v * 32)) % 2;
      return 0.4 + 0.3 * (over ? a : b) + 0.12 * value(u, v, 9, 9, 4);
    },
    (u, v) => 0.5 + 0.1 * (value(u, v, 32, 32, 3) - 0.5) + 0.12 * (value(u, v, 6, 6, 5) - 0.5),
  );
}

/** Trodden earth: overlapping dabs of dry soil, darker hollows, and small stones pressed in. */
export function dirtDetail(): Texture {
  return stamped(1024, 1.5, (g, size) => {
    const rng = createRng('look-trial/dirt');
    g.fillStyle = grey(0.42);
    g.fillRect(0, 0, size, size);
    const dab = (
      x: number,
      y: number,
      l: number,
      w: number,
      a: number,
      v: number,
      alpha: number,
    ) => {
      g.globalAlpha = alpha;
      g.fillStyle = grey(v);
      g.beginPath();
      g.ellipse(x, y, l, w, a, 0, TAU);
      g.fill();
    };
    for (let i = 0; i < 2600; i++) {
      const t = i / 2600;
      const l = rng.float(60, 110) * (1 - t) + rng.float(9, 26);
      const a = rng.float(-0.5, 0.5);
      const v = rng.float(0.26, 0.62);
      wrapped(size, rng.float(0, size), rng.float(0, size), 140, (x, y) =>
        dab(x, y, l, l * 0.42, a, v, 0.3),
      );
    }
    for (let i = 0; i < 900; i++) {
      const r = rng.float(1.6, 4) * (rng.next() < 0.12 ? 2.4 : 1);
      const a = rng.float(0, TAU);
      const v = rng.float(0.5, 0.82);
      wrapped(size, rng.float(0, size), rng.float(0, size), 20, (x, y) => {
        dab(x + r * 0.35, y + r * 0.5, r * 1.15, r * 0.9, a, 0.16, 0.6);
        dab(x, y, r, r * 0.75, a, v, 1);
        dab(x - r * 0.2, y - r * 0.2, r * 0.5, r * 0.35, a, Math.min(1, v + 0.12), 1);
      });
    }
    g.globalAlpha = 1;
  });
}

const PAINTS = {
  dirt: dirtDetail,
  litter: litterDetail,
  turf: turfDetail,
  leaves: leafAtlas,
  bark: barkDetail,
  birch: birchDetail,
  rock: rockDetail,
  plates: plateDetail,
} satisfies Record<string, () => Texture>;
export type Painted = Record<keyof typeof PAINTS, Texture>;

/** Paints all that the forest needs, one picture at a time. */
export function* painting(): Parts<Painted> {
  const out: Partial<Painted> = {};
  for (const [name, paint] of Object.entries(PAINTS)) {
    out[name as keyof Painted] = paint();
    yield;
  }
  return out as Painted;
}
