/*
 * Carved edges for HUD panels (#296 round 6, the identity approved after the round 5 trial): the
 * outline of a card broken into short straight facets that wander a little off the line, as a
 * knife leaves a camp sign, the same cut as the glyphs (`carved-icons.ts`) at panel scale.
 *
 * The facets come from a fixed hash and a per-card seed, never a random number: each card has
 * its own edge, the same every time. Corners are kept on the line, so a card's size never grows.
 */

/** A fixed hash in [-1, 1]. */
export function carveHash(a: number, b: number, c: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

export interface CarveCut {
  /** Picks this card's facets. */
  readonly seed: number;
  /** How far an edge wanders off its line, px (the round 5 trial cut 0.9; approved: a third less). */
  readonly chisel: number;
  /** Facet length, px. */
  readonly step?: number;
}

/** Panels: a third less wander than the trial's 0.9 px. */
export const PANEL_CHISEL = 0.6;
/** The item tag: half the trial's wander. */
export const TAG_CHISEL = 0.45;
export const CARVE_STEP = 7;

type Pt = readonly [number, number];

const f = (n: number) => String(Math.round(n * 100) / 100);

/**
 * Points along a straight edge from `a` to `b` (neither end included), each pushed off the line by
 * up to `chisel` along the edge's normal. `k0` keeps facets of different edges apart in the hash.
 */
export function facets(a: Pt, b: Pt, cut: CarveCut, k0: number): Pt[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const step = cut.step ?? CARVE_STEP;
  const n = Math.floor(len / step);
  if (n < 1 || len === 0) return [];
  const nx = -(b[1] - a[1]) / len;
  const ny = (b[0] - a[0]) / len;
  const out: Pt[] = [];
  for (let k = 1; k <= n; k++) {
    const t = k / (n + 1);
    const off = carveHash(cut.seed, k0, k) * cut.chisel;
    out.push([a[0] + (b[0] - a[0]) * t + nx * off, a[1] + (b[1] - a[1]) * t + ny * off]);
  }
  return out;
}

/**
 * A `w` by `h` box with corners of radius `r`, carved, as one closed SVG path from (0, 0). The
 * corners are cut as two or three facets of their own (a carver's corner, not a compass curve).
 */
export function carvedRoundRect(w: number, h: number, r: number, cut: CarveCut): string {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  const pts: Pt[] = [];
  // Corner centres, and the angle each corner's arc starts at (degrees, 0 = +x, 90 = down).
  const corners: [number, number, number][] = [
    [w - rr, rr, 270],
    [w - rr, h - rr, 0],
    [rr, h - rr, 90],
    [rr, rr, 180],
  ];
  corners.forEach(([cx, cy, a0], i) => {
    // Points on the arc, the ends on the straight edges: a facet every 3 px or so, at least three
    // (two made the "-N" pill an octagon at 3x).
    const steps = rr < 3 ? 1 : Math.max(3, Math.round((rr * Math.PI) / 2 / 3));
    const arc: Pt[] = [];
    for (let s = 0; s <= steps; s++) {
      const a = ((a0 + (90 * s) / steps) * Math.PI) / 180;
      arc.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
    }
    if (pts.length > 0) pts.push(...facets(pts[pts.length - 1]!, arc[0]!, cut, i));
    pts.push(...arc);
  });
  pts.push(...facets(pts[pts.length - 1]!, pts[0]!, cut, 4));
  return `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`;
}

/** Round buttons' rims (#296 round 7: "a slightly rough rim"): a little more than a panel's. */
export const DISC_CHISEL = 0.8;

/**
 * A `d`-wide disc, carved, as one closed SVG path in a `d` by `d` box: short straight facets round
 * the circle, each corner pulled in by up to `chisel` (never out, so the disc never grows).
 */
export function carvedDisc(d: number, cut: CarveCut): string {
  const r = d / 2;
  const step = cut.step ?? CARVE_STEP;
  const n = Math.max(12, Math.round((Math.PI * d) / step));
  const pts: Pt[] = [];
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n;
    const rr = r - ((carveHash(cut.seed, 9, k) + 1) / 2) * cut.chisel;
    pts.push([r + rr * Math.cos(a), r + rr * Math.sin(a)]);
  }
  return `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`;
}

/** `carvedDisc` as a CSS `url()` for a mask (the disc opaque, the rest clear). */
export function carvedDiscMask(d: number, cut: CarveCut): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${f(d)}' height='${f(d)}' viewBox='0 0 ${f(d)} ${f(d)}'><path d='${carvedDisc(d, cut)}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/**
 * `carvedRoundRect`, remembered (#412): the HUD re-renders with each snapshot from the game, and
 * each of its carved cards drew its same outline again every time, about half of the HUD's work
 * (profiled on a production build). A size, a seed and a cut always carve the same outline; the
 * few sizes a HUD shows are kept.
 */
export function carvedRoundRectKept(w: number, h: number, r: number, cut: CarveCut): string {
  const key = `${w},${h},${r},${cut.seed},${cut.chisel},${cut.step ?? ''}`;
  let path = kept.get(key);
  if (path === undefined) {
    if (kept.size >= KEPT) kept.clear();
    path = carvedRoundRect(w, h, r, cut);
    kept.set(key, path);
  }
  return path;
}
const KEPT = 256;
const kept = new Map<string, string>();
