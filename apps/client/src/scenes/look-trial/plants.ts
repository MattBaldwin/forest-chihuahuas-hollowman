import { createRng, type Rng } from '@fch/shared';
import {
  type BufferGeometry,
  Color,
  IcosahedronGeometry,
  OctahedronGeometry,
  Vector3,
} from 'three';
import { boughOf, Builder, STALK, tube, type TubeStop } from './builder';
import type { Perch } from './hang';
import { FROND, LEAF_CELL, type LeafCell } from './textures';

/**
 * The trial's plants (#315), grown in code. A crown is a handful of rounded masses; leaf cards
 * cover each mass and take their normals from it, so a tree shades as big soft shapes and only its
 * edge is leafy.
 */
const c = (hex: string) => new Color(hex);
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

export interface LeafColors {
  /** Shaded inside and underside, body, and sunlit top. */
  dark: string;
  mid: string;
  light: string;
}
export interface TreeModel {
  wood: BufferGeometry;
  leaves: BufferGeometry;
  /** What its crown's shadow is cast from. */
  shade: () => BufferGeometry;
  /** The trunk alone, if its branches only show against the sky and not in its shadow. */
  trunk?: BufferGeometry;
  /** Where something could be tied: out on its branches, or up inside its masses. */
  perches: Perch[];
}
/**
 * 0 up close, 1 in the middle distance, 2 far off: the same plant from fewer, larger pieces. Trees
 * have one more for the far side of the forest.
 */
export type Detail = 0 | 1 | 2;
export type TreeDetail = Detail | 3;

function ramp(k: LeafColors): (t: number, out: Color) => Color {
  const [a, b, d] = [c(k.dark), c(k.mid), c(k.light)];
  return (t, out) =>
    t < 0.5 ? out.copy(a).lerp(b, Math.max(0, t) * 2) : out.copy(b).lerp(d, Math.min(1, t) * 2 - 1);
}

/** A spot inside a leaf of the atlas, for solid shapes that share the leaves' material. */
export const SOLID = { u: 0.25, v: 0.75 } as const;
/** A broad leaf's veins: where on it a point is, hidden inside the solid spot (`VEINS`). */
export const VEINED = 0.003;
/**
 * Whether a plant is all solid shapes and low: nothing in it is a picture with holes, turns to the
 * camera, or grows high enough to be cleared from the view (`ltClear`).
 */
export function isSolid(g: BufferGeometry): boolean {
  const [uv, card, at] = ['uv', 'aCard', 'position'].map((name) => g.getAttribute(name));
  if (!uv || !card || !at) return false;
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = [uv.getX(i) - SOLID.u, uv.getY(i) - SOLID.v];
    if (Math.abs(u) > 2 * VEINED || Math.abs(v) > 2 * VEINED) return false;
    if ((card.getY(i) !== STALK && (card.getX(i) || card.getY(i))) || at.getY(i) > 1.4)
      return false;
  }
  return true;
}

interface Puff {
  at: Vector3;
  r: number;
  /** Vertical squash. */
  flat: number;
}

/** A leaf cluster: a flat card the shader turns to the camera, so it is never seen edge-on. */
function card(
  b: Builder,
  at: Vector3,
  roll: number,
  size: number,
  normal: Vector3,
  color: Color,
  cell: LeafCell,
  wind: number,
): void {
  const cos = Math.cos(roll) * size * 0.5;
  const sin = Math.sin(roll) * size * 0.5;
  const [u0, v0] = LEAF_CELL[cell];
  // Half of them mirrored: with any roll and size, one picture never lines up with itself.
  const flip = Math.sin(roll * 57.3) < 0 ? -1 : 1;
  const id = (
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const
  ).map(([i, j]) => {
    const v = b.vertex(
      at,
      normal,
      color,
      u0 + 0.004 + (i * flip + 1) * 0.246,
      v0 + 0.004 + (j + 1) * 0.246,
      wind,
    );
    b.card[v * 2] = i * cos - j * sin;
    b.card[v * 2 + 1] = i * sin + j * cos;
    return v;
  }) as [number, number, number, number];
  b.quad(...id);
}

/** `many` of `all`, as far from each other as can be, beginning with the one furthest from `mid`. */
function spread<T extends { at: Vector3 }>(all: readonly T[], mid: Vector3, many: number): T[] {
  if (many >= all.length) return [...all];
  const apart = all.map(() => Infinity);
  const picked: T[] = [];
  let next = all.reduce(
    (best, l, i) => (l.at.distanceToSquared(mid) > all[best]!.at.distanceToSquared(mid) ? i : best),
    0,
  );
  while (picked.length < many) {
    const last = all[next]!;
    picked.push(last);
    all.forEach((l, i) => (apart[i] = Math.min(apart[i]!, l.at.distanceToSquared(last.at))));
    next = apart.reduce((best, d, i) => (d > apart[best]! ? i : best), 0);
  }
  return picked;
}

function crown(
  b: Builder,
  rng: Rng,
  puffs: readonly Puff[],
  colors: LeafColors,
  o: { cell: LeafCell; size: number; density: number; wind: number; core?: number },
  detail: TreeDetail = 0,
): void {
  const tint = ramp(colors);
  let lo = Infinity;
  let hi = -Infinity;
  const mid = V();
  for (const p of puffs) {
    lo = Math.min(lo, p.at.y - p.r * p.flat);
    hi = Math.max(hi, p.at.y + p.r * p.flat);
    mid.addScaledVector(p.at, 1 / puffs.length);
  }
  const color = new Color();
  const dir = V();
  const at = V();
  const n = V();
  const face = V();
  // Coarser balls have the same bulk, so the leaves in front still hide them.
  const balls = [
    new IcosahedronGeometry(1, 1),
    new IcosahedronGeometry(1.14, 0),
    new OctahedronGeometry(1.4, 0),
  ] as const;
  const largest = Math.max(...puffs.map((p) => p.r));
  for (const p of puffs) {
    const small = p.r < largest * 0.5;
    const ball = balls[detail === 3 ? 2 : detail === 0 && !small ? 0 : 1];
    // The dark heart of each mass: nothing shows through but the leaves in front of it.
    const pos = ball.attributes.position!;
    const base = b.count;
    // Smaller where the leaves in front are set back (below), or it would come out between them.
    const k = (o.core ?? 0.74) * [1, 0.78, 0.66, 0.78][detail]!;
    for (let i = 0; i < pos.count; i++) {
      dir.fromBufferAttribute(pos, i);
      const lump = 1 + 0.12 * Math.sin(dir.x * 5 + p.at.x) * Math.sin(dir.y * 6 + p.at.y);
      at.set(dir.x, dir.y * p.flat, dir.z)
        .multiplyScalar(p.r * k * lump)
        .add(p.at);
      tint(0.2 + 0.34 * (dir.y * 0.5 + 0.5), color);
      // Marked for the shader, which paints leaves on it.
      b.card[b.vertex(at, dir, color, SOLID.u, SOLID.v, o.wind * 0.5) * 2 + 1] = -50;
    }
    if (detail < 2 || !small) for (let i = 0; i < pos.count; i++) b.index.push(base + i);
    // Even the smallest mass keeps enough leaves to hide its heart.
    const many = (d: TreeDetail) =>
      Math.max([14, 9, 5, 4][d]!, Math.round(p.r * p.r * o.density * [0.72, 0.42, 0.16, 0.08][d]!));
    const count = many(0);
    // The simpler models keep some of the finest one's own leaves, each where it was and as it was,
    // only larger: one can turn into the other without the crown changing shape. Of those that
    // show, spread out: a mass at the rim shows few, and must not lose them all.
    const kept = many(detail) / count;
    const grown = [1.12, 1.4, 2.2, 2.7][detail]!;
    const shown: {
      at: Vector3;
      dir: Vector3;
      n: Vector3;
      color: Color;
      roll: number;
      size: number;
    }[] = [];
    for (let i = 0; i < count; i++) {
      const y = 1 - (2 * (i + 0.5)) / count;
      const a = i * 2.39996 + p.at.x;
      const s = Math.sqrt(1 - y * y);
      dir.set(Math.cos(a) * s, y, Math.sin(a) * s);
      const out = rng.float(0.82, 1.08);
      at.set(dir.x, dir.y * p.flat, dir.z)
        .multiplyScalar(p.r * out)
        .add(p.at);
      // Skip what sits well inside a neighbour; shade what is close to one.
      let near = 9;
      for (const q of puffs)
        if (q !== p)
          near = Math.min(
            near,
            Math.hypot(at.x - q.at.x, (at.y - q.at.y) / q.flat, at.z - q.at.z) / q.r,
          );
      if (near < 0.72) continue;
      const nook = Math.min(1, Math.max(0, (near - 0.72) / 0.5));
      const h = (at.y - lo) / (hi - lo);
      const t = 0.06 + 0.42 * h + 0.36 * (dir.y * 0.5 + 0.5) + rng.float(-0.09, 0.09);
      tint(t * (0.45 + 0.55 * nook), color);
      n.copy(dir).multiplyScalar(0.85).addScaledVector(face.subVectors(at, mid).normalize(), 0.45);
      n.y += 0.18;
      n.normalize();
      const roll = rng.float(0, 6.28);
      const size = o.size * (0.62 + 0.72 * rng.next() ** 1.4);
      const leaf = { at: at.clone(), dir: dir.clone(), n: n.clone(), color: color.clone() };
      shown.push({ ...leaf, roll, size });
    }
    const stay = spread(
      shown,
      mid,
      Math.max(detail === 3 ? 2 : 3, Math.round(shown.length * kept)),
    );
    // A leaf that stands for its neighbours has the colour of them all. With its own alone, a crown
    // showed yellow clumps where it had none before, and lost them again.
    const sums = stay.map(() => new Color(0, 0, 0));
    const counts = stay.map(() => 0);
    for (const leaf of shown) {
      let best = 0;
      stay.forEach((k, i) => {
        if (k.at.distanceToSquared(leaf.at) < stay[best]!.at.distanceToSquared(leaf.at)) best = i;
      });
      sums[best]!.add(leaf.color);
      counts[best]!++;
    }
    for (const [i, leaf] of stay.entries()) {
      leaf.color = sums[i]!.multiplyScalar(1 / counts[i]!);
      // Set back by what it has grown, or the outline would swell with it.
      const g = Math.min(grown, 1.12 + (1.5 * p.r * p.flat) / leaf.size);
      const back = (g - 1.12) * leaf.size * 0.43;
      leaf.at.x -= leaf.dir.x * back;
      leaf.at.y -= leaf.dir.y * p.flat * back;
      leaf.at.z -= leaf.dir.z * back;
      card(b, leaf.at, leaf.roll, leaf.size * g, leaf.n, leaf.color, o.cell, o.wind);
    }
  }
  for (const b of balls) b.dispose();
}

/**
 * The masses alone, a little fuller: what a crown's shadow is cast from. Plain solids of the same
 * bulk: a shadow's edge is softer than their corners.
 */
function masses(puffs: readonly Puff[], size: number): BufferGeometry {
  const b = new Builder();
  const ball = new IcosahedronGeometry(size * 1.14, 0);
  const pos = ball.attributes.position!;
  const white = c('#fff');
  const dir = V();
  for (const p of puffs)
    for (let i = 0; i < pos.count; i++) {
      dir.fromBufferAttribute(pos, i);
      const at = V(dir.x, dir.y * p.flat, dir.z)
        .multiplyScalar(p.r)
        .add(p.at);
      b.index.push(b.vertex(at, dir, white, SOLID.u, SOLID.v));
    }
  ball.dispose();
  return b.geometry();
}

export interface BroadleafSpec {
  seed: string;
  height: number;
  /** Trunk radius at the breast, and how high the lowest masses hang. */
  girth: number;
  clear: number;
  /** Crown half-width. */
  spread: number;
  puffs: number;
  lean?: number;
  bark: readonly [foot: string, body: string, top: string];
  colors: LeafColors;
  cell?: LeafCell;
  cardSize?: number;
  flare?: number;
}

/** A trunk on flared roots, dividing into limbs that each carry a mass of leaves. */
export function broadleaf(s: BroadleafSpec, detail: TreeDetail = 0): TreeModel {
  const rng = createRng(s.seed);
  const wood = new Builder();
  const leaves = new Builder();
  const [foot, body, top] = s.bark.map(c) as [Color, Color, Color];
  const bend = V(rng.float(-0.5, 0.5) + (s.lean ?? 0), 0, rng.float(-0.4, 0.4));
  const flare = s.flare ?? 1;
  const roots = 5 + rng.int(0, 1);
  const phase = rng.float(0, 6.28);
  const centre = (y: number) => {
    const t = y / s.height;
    return V(
      bend.x * t * t * s.height * 0.22 + Math.sin(t * 5 + phase) * s.girth * 0.5 * t,
      y,
      bend.z * t * t * s.height * 0.22,
    );
  };
  const fork = s.clear + (s.height - s.clear) * 0.3;
  const stops: TubeStop[] = [];
  // Wood takes the crown's shade as it goes in: lit bark among dark leaves looks cut off.
  // Bark in green shade, not green: under the tree, with its leaves out of the way, one sees both.
  const within = c(s.colors.dark)
    .lerp(c(s.colors.mid), 0.5)
    .multiplyScalar(1.1)
    .lerp(top.clone().multiplyScalar(0.42), 0.55);
  const inCrown = (y: number) =>
    0.78 * Math.min(1, Math.max(0, (y - s.clear * 0.72) / (s.clear * 0.34)));
  const barkAt = (y: number) =>
    foot
      .clone()
      .lerp(body, Math.min(1, Math.max(0, y) / 1.6))
      .lerp(top, Math.min(1, (Math.max(0, y) / s.height) * 1.3))
      .lerp(within, inCrown(y));
  const heights = [-1, 0, 0.12, 0.28, 0.5, 0.85, 1.4, 2.2, 3.2];
  for (let y = 4.4; y < fork; y += 1.3) heights.push(y);
  heights.push(fork);
  // On up through the crown to a point: a trunk that stops at the fork shows as a snapped pipe.
  const tip = fork + (s.height - fork) * 0.62;
  heights.push(fork + (tip - fork) * 0.5, tip);
  if (detail === 3) heights.splice(0, heights.length, -1, 0.5, 2.2, fork, tip);
  for (const y of heights) {
    const t = Math.max(0, y) / s.height;
    const thin = y > fork ? 1 - (0.97 * (y - fork)) / (tip - fork) : 1;
    stops.push({
      at: centre(y),
      radius: s.girth * (1.12 - 0.72 * t) * thin,
      color: barkAt(y),
    });
  }
  const swell = (y: number) => Math.exp(-Math.max(0, y) * 2.3) * flare;
  tube(
    wood,
    stops,
    [28, 12, 6, 4][detail]!,
    (a, k) => {
      const y = heights[k]!;
      const root = Math.max(0, Math.cos(a * roots + phase + Math.sin(a * 2 + phase) * 0.7));
      return 1 + swell(y) * (0.32 + 1.25 * root * root) + 0.045 * Math.sin(a * 7 + phase + y * 0.8);
    },
    // Twice round, whole, at the bark's scale (0.62): no seam.
    2 / 0.62,
  );
  // The masses: one crowning the tree, the rest spiralling round it, larger low down.
  const puffs: Puff[] = [];
  const crownHeight = s.height - s.clear;
  for (let i = 0; i < s.puffs; i++) {
    const t = i / (s.puffs - 1);
    const a = i * 2.39996 + phase;
    const out = s.spread * Math.sin(Math.PI * (0.16 + 0.8 * t)) * rng.float(0.56, 0.86);
    const y = s.clear + crownHeight * (0.16 + 0.7 * t) + rng.float(-0.4, 0.4);
    const p = centre(y);
    p.x += Math.cos(a) * out;
    p.z += Math.sin(a) * out;
    puffs.push({
      at: p,
      r: s.spread * rng.float(0.36, 0.56) * (1.12 - 0.32 * t),
      flat: rng.float(0.66, 0.84),
    });
  }
  // Small masses riding on the big ones break up their round outlines.
  for (const p of puffs.slice()) {
    for (let i = 0; i < 2; i++) {
      const a = rng.float(0, 6.28);
      const up = rng.float(-0.15, 0.75);
      const k = Math.sqrt(1 - up * up);
      const at = p.at
        .clone()
        .add(V(Math.cos(a) * k * p.r * 0.95, up * p.r * p.flat, Math.sin(a) * k * p.r * 0.95));
      puffs.push({ at, r: p.r * rng.float(0.34, 0.52), flat: 0.85 });
    }
  }
  const main = puffs.slice(0, s.puffs);
  for (const p of main) {
    const from = centre(Math.min(fork, Math.max(s.clear * 0.75, p.at.y - p.r * 1.25)));
    const to = p.at.clone();
    const mid = from.clone().lerp(to, 0.5);
    mid.y -= from.distanceTo(to) * 0.1;
    const r0 = s.girth * 0.42;
    const bough = boughOf(from.y, to, true);
    // It widens into the trunk and has the trunk's own colour there: a pipe stuck into the bark
    // looks sawn off below.
    const root = barkAt(from.y);
    const thick = (t: number) => r0 * (1 - 0.75 * t + 0.7 * Math.max(0, 1 - t / 0.3) ** 2);
    const limb = (detail ? [0, 0.33, 0.66, 1] : [0, 0.13, 0.33, 0.66, 1]).map((t) => ({
      at: from
        .clone()
        .multiplyScalar((1 - t) ** 2)
        .addScaledVector(mid, 2 * t * (1 - t))
        .addScaledVector(to, t * t),
      radius: thick(t),
      color: root.clone().lerp(within, Math.min(1, t * 2.2)),
      wind: thick(t),
      bough,
    }));
    tube(
      wood,
      detail < 2 ? limb : [limb[0]!, limb.at(-1)!],
      [7, 4, 3, 3][detail]!,
      undefined,
      1 / 0.62,
    );
  }
  crown(
    leaves,
    rng,
    puffs,
    s.colors,
    {
      cell: s.cell ?? 'broad',
      size: s.cardSize ?? 1.25,
      density: s.cell === 'small' ? 24 : 21,
      wind: 1,
      core: s.cell === 'small' ? 0.58 : 0.7,
    },
    detail,
  );
  return {
    wood: wood.geometry(),
    leaves: leaves.geometry(),
    shade: () => masses(puffs, 0.94),
    perches: main.map((p) => ({ x: p.at.x, y: p.at.y, z: p.at.z })),
  };
}

export interface ConiferSpec {
  seed: string;
  height: number;
  girth: number;
  clear: number;
  spread: number;
  tiers: number;
  bark: readonly [string, string];
  colors: LeafColors;
  /** How much it has lost to age (0 none): stretches of dead branches. */
  gaps?: number;
}

interface Bough {
  /** Where it leaves the trunk, which way it goes, how far, and how it hangs. */
  y: number;
  a: number;
  len: number;
  rise: number;
  droop: number;
  /** Height in the crown (0 foot, 1 top). */
  t: number;
  /** A number of its own, for everything else about it. */
  own: number;
  /** Dead: the branch alone. */
  bare: boolean;
}

/**
 * A card that turns about its own length to face the camera (`AXIAL` in the shader): from `at`
 * along `axis`. A card is small, so what turns is a spray and never a whole bough.
 */
function spray(
  b: Builder,
  at: Vector3,
  axis: Vector3,
  len: number,
  wide: number,
  color: Color,
  wind: number,
  /** What it grows on (`boughOf`). */
  bough: number,
  /** Where it starts, if not the same: one long spray for a whole bough is dark at the trunk. */
  foot = color,
): void {
  const [u0, v0] = LEAF_CELL.bough;
  const flip = Math.sin(at.x * 91 + at.y * 57 + at.z * 73) < 0 ? -1 : 1;
  const id = (
    [
      [0, -1],
      [1, -1],
      [1, 1],
      [0, 1],
    ] as const
  ).map(([f, j]) => {
    const v = b.vertex(
      at,
      axis,
      f ? color : foot,
      u0 + 0.004 + f * 0.488,
      v0 + 0.25 + j * flip * 0.2,
      bough + wind * (0.4 + 0.6 * f),
    );
    b.card[v * 2] = f * len;
    // Past 50 marks a card of this sort: no other is anywhere near that wide.
    b.card[v * 2 + 1] = 100 + j * wide;
    return v;
  }) as [number, number, number, number];
  b.quad(...id);
}

/**
 * A conifer: a bare foot, then boughs at uneven heights and lengths, each a branch out of the trunk
 * carrying small sprays. Every distance model is made from the same boughs, so the outline holds.
 */
export function conifer(s: ConiferSpec, detail: TreeDetail = 0): TreeModel {
  const rng = createRng(s.seed);
  const wood = new Builder();
  const leaves = new Builder();
  const [foot, body] = s.bark.map(c) as [Color, Color];
  const phase = rng.float(0, 6.28);
  const radius = (y: number) => Math.max(0.02, s.girth * (1 - 0.97 * (Math.max(0, y) / s.height)));
  const within = c(s.colors.dark).multiplyScalar(0.6);
  // In the crown the trunk goes as dark as what is round it.
  const bark = (y: number) =>
    foot
      .clone()
      .lerp(body, Math.min(1, Math.max(0, y) / 2))
      .lerp(within, 0.6 * Math.min(1, Math.max(0, (y - s.clear) / 5)));
  const close = [-0.9, 0, 0.15, 0.4, 0.8, 1.6, 3, s.height * 0.5, s.height * 0.97];
  // From further off a ring where the bark is brightest and one where the crown's shade is whole:
  // without them the trunk turned lighter in one picture when the closer model came.
  const far =
    s.height < 6
      ? [-0.9, 0.3, s.clear + 2, s.height * 0.95]
      : [-0.9, 0.3, Math.min(2.4, s.clear + 0.3), s.height * 0.5, s.height * 0.95];
  const heights = detail < 2 ? close : far;
  tube(
    wood,
    heights.map((y) => ({
      at: V(0, y, 0),
      radius: radius(y),
      color: bark(y),
    })),
    [12, 7, 4, 4][detail]!,
    (a, k) => {
      const root = Math.max(0, Math.cos(a * 5 + phase));
      return 1 + Math.exp(-Math.max(0, heights[k]!) * 3) * (0.25 + 0.9 * root * root);
    },
    // Twice round, whole, at the bark's scale (0.62): no seam.
    2 / 0.62,
  );

  const trunk = wood.geometry();
  const boughs: Bough[] = [];
  // Fuller on one side, and lopped here and there: no two outlines alike from any side.
  const heavy = rng.float(0, 6.28);
  const gap = rng.float(0, 6.28);
  const thin = s.gaps ?? 0;
  for (let k = 0; k < s.tiers; k++) {
    const t0 = k / (s.tiers - 1);
    // An old tree has lost whole stretches, more of them low down.
    const lost = thin * (1.15 - 0.6 * t0) * (0.5 + 0.5 * Math.sin(k * 1.9 + phase));
    const n = Math.round(6.4 - 1.8 * t0);
    for (let i = 0; i < n; i++) {
      const t = Math.min(1, Math.max(0, t0 + rng.float(-0.55, 0.55) / s.tiers));
      const a = phase + k * 1.31 + (i / n) * 6.283 + rng.float(-0.3, 0.3);
      let len = s.spread * (1 - t) ** 0.78 * rng.float(0.68, 1.12) + 0.28;
      len *= 1 + 0.16 * Math.cos(a - heavy);
      if (Math.cos(a - gap) > 0.8 && Math.sin(t * 17 + gap) > 0.45) len *= 0.5;
      // The lowest are short of light: shorter, thinner and hanging.
      len *= Math.min(1, 0.62 + t * 4);
      boughs.push({
        y: s.clear + (s.height - s.clear) * t ** 0.94 * 0.97,
        a,
        len,
        rise: 0.05 + 0.5 * t + rng.float(-0.08, 0.08),
        droop: 0.52 - 0.3 * t + rng.float(-0.1, 0.14),
        t,
        own: rng.next(),
        bare: rng.next() < lost,
      });
    }
  }
  const tint = ramp(s.colors);
  const color = new Color();
  const dead = foot.clone().lerp(body, 0.35).multiplyScalar(0.8);
  const out = V();
  const side = V();
  const axis = V();
  const at = V();
  // A young tree fades whole: stripped of its needles near the camera it was a stake.
  const low = s.height < 6;
  boughs.forEach((q, i) => {
    out.set(Math.cos(q.a), 0, Math.sin(q.a));
    side.set(-out.z, 0, out.x);
    const point = (f: number, into: Vector3) =>
      into
        .copy(out)
        .multiplyScalar(radius(q.y) * 0.6 + q.len * f)
        .setY(q.y + q.len * (q.rise * f - q.droop * f * f));
    const slope = (f: number) => q.rise - 2 * q.droop * f;
    const bough = boughOf(q.y, point(1, V()), low);
    const hue = (f: number, more = 0) =>
      tint(0.1 + 0.42 * f + 0.22 * q.t + 0.16 * (q.own - 0.5) + more, color);
    if (detail >= 2) {
      if (q.bare) return;
      // One spray to a bough, and low down every fifth left to its neighbours.
      if (i % 5 === 4 && q.t < 0.5) return;
      // The far side of the forest: every other one, twice as broad.
      if (detail === 3 && i % 2 && q.t < 0.85) return;
      const broad = detail === 3 && q.t < 0.85 ? 1.9 : 1;
      axis.copy(out).setY(slope(0.45)).normalize();
      const foot = hue(0.12).clone();
      spray(
        leaves,
        point(0, at),
        axis,
        q.len * 1.05,
        (q.len * 0.2 + 0.12) * broad,
        hue(0.95),
        0.4,
        bough,
        foot,
      );
      return;
    }
    if (detail === 0) {
      // The branch itself starts inside the trunk, tapers and droops with its bough. Within a hand
      // of the bark it swells into a collar of the trunk's colour, or it looks stuck on. Those a
      // player can look up at are round; higher up three sides do.
      const thick = 0.012 + q.len * 0.011;
      const low = q.y < 4.5;
      const skin = (radius(q.y) * 0.4) / q.len;
      const knot = (m: number) => Math.min(0.36, skin + m / q.len);
      const stops: readonly (readonly [f: number, wide: number])[] = low
        ? [
            [0, 1.9],
            [knot(0.02), 1.55],
            [knot(0.14), 1.08],
            [0.46, 0.68],
            [0.72, 0.2],
          ]
        : [
            [0, 1.8],
            [0.22, 0.95],
            [0.46, 0.65],
            [0.72, 0.2],
          ];
      tube(
        wood,
        stops.map(([f, wide], k) => ({
          at: point(f, V()),
          radius: thick * wide,
          wind: thick * wide,
          bough,
          color: k ? bark(q.y).lerp(dead, low && k === 1 ? 0.4 : 1) : bark(q.y),
        })),
        low ? 5 : 3,
      );
    }
    if (q.bare) {
      // From further off its branch still has to be there, or the last sprays hang in the sky.
      if (detail)
        tube(
          wood,
          [0, 0.4, 0.74].map((f) => ({
            at: point(f, V()),
            radius: (0.012 + q.len * 0.011) * (1.1 - f),
            wind: (0.012 + q.len * 0.011) * (1.1 - f),
            bough,
            color: f ? dead : bark(q.y),
          })),
          3,
        );
      // Dying, not bare: a last spray or two towards the tip.
      for (const f of [0.42, 0.66]) {
        axis
          .copy(out)
          .addScaledVector(side, f < 0.5 ? 0.6 : -0.3)
          .setY(slope(f) - 0.2)
          .normalize();
        const long = 0.3 + q.len * 0.2;
        spray(leaves, point(f, at), axis, long, long * 0.3, hue(0.3), 0.6, bough);
      }
      return;
    }
    // Sprays either side and one at the tip, longest in the middle of the bough.
    const pairs = detail === 0 ? (q.len > 1.5 ? 4 : q.len > 0.8 ? 3 : 2) : q.len > 1.2 ? 2 : 1;
    for (let k = 0; k < pairs; k++)
      for (const j of [-1, 1]) {
        const own = Math.sin(q.own * 97 + k * 31 + j * 13);
        const f = (k + 0.55 + 0.16 * j + 0.12 * own) / (pairs + 0.55);
        // Some are missing low down, where the branch shows.
        if (q.t < 0.12 && own > 0.45) continue;
        const turn = j * (0.78 + 0.2 * own) * (1 - 0.3 * f);
        axis
          .copy(out)
          .multiplyScalar(Math.cos(turn))
          .addScaledVector(side, Math.sin(turn))
          .setY(slope(f) - 0.16 + 0.12 * own)
          .normalize();
        const long = (0.3 + q.len * (detail ? 0.31 : 0.25)) * (1.15 - 0.45 * f) * (1 + 0.16 * own);
        spray(
          leaves,
          point(f * 0.9, at),
          axis,
          long,
          long * 0.34,
          hue(f, 0.05 * own),
          0.4 + 0.4 * f,
          bough,
        );
      }
    axis.copy(out).setY(slope(0.8)).normalize();
    const from = detail ? 0.28 : 0.56;
    // The long one starts as dark as those it stands for, or the tree pales with the distance.
    const base = hue(detail ? 0.42 : 0.95).clone();
    spray(
      leaves,
      point(from, at),
      axis,
      q.len * (1.04 - from) + 0.12,
      (q.len * (1.04 - from) + 0.12) * (detail ? 0.24 : 0.3),
      hue(0.95),
      0.8,
      bough,
      base,
    );
  });
  // Short growth against the trunk, crossing in front of it: no bare pole from any side.
  // The same at every distance, or needles jump from beside the trunk to across it.
  const inner = 46;
  for (let k = 0; k < inner; k++) {
    if (detail && k % 4 === 3) continue;
    if (detail >= 2 && k % 4 === 1) continue;
    const t = 0.08 + (0.88 * (k + 0.5)) / inner;
    const turn = phase + k * 2.4;
    const own = Math.sin(k * 7.3 + phase);
    out.set(Math.cos(turn), 0, Math.sin(turn));
    side.set(-out.z, 0, out.x);
    const y = s.clear + (s.height - s.clear) * t;
    // Level with the eye a sprig across the trunk looks pasted on.
    if (s.height > 6 && y < 5) continue;
    const long = (0.4 + 0.34 * s.spread * (1 - t)) * (1 + 0.25 * own) * (detail < 2 ? 1 : 1.35);
    axis
      .copy(out)
      .multiplyScalar(0.6)
      .addScaledVector(side, k % 2 ? 0.8 : -0.8)
      .setY(-0.3 + 0.35 * own)
      .normalize();
    at.copy(out)
      .multiplyScalar(radius(y) * 1.05)
      .addScaledVector(axis, -long * 0.45)
      .addScaledVector(out, long * 0.2)
      .setY(y);
    const tip = boughOf(y, at.clone().addScaledVector(axis, long), low);
    spray(leaves, at, axis, long, long * 0.36, tint(0.08 + 0.3 * t + 0.08 * own, color), 0.2, tip);
  }
  // The leader.
  spray(
    leaves,
    at.set(0, s.height * 0.93, 0),
    axis.set(0.05, 1, 0).normalize(),
    s.height * 0.1,
    0.3,
    tint(0.7, color),
    0.6,
    boughOf(s.height * 0.93, V(0, s.height, 0), low),
  );
  // A metre from the trunk along each whole bough: there its branch still bears something, and the
  // sprays on it hide the knot.
  const perches = boughs
    .filter((q) => !q.bare && q.len > 1.4)
    .map((q) => {
      const out = 1;
      const f = (out - radius(q.y) * 0.6) / q.len;
      const y = q.y + q.len * (q.rise * f - q.droop * f * f);
      return { x: Math.cos(q.a) * out, y, z: Math.sin(q.a) * out };
    });
  return {
    wood: wood.geometry(),
    leaves: leaves.geometry(),
    shade: () => skirts(boughs, s),
    trunk,
    perches,
  };
}

/** What a conifer's shadow is cast from: a few ragged skirts as wide as its boughs. */
function skirts(boughs: readonly Bough[], s: ConiferSpec): BufferGeometry {
  const b = new Builder();
  const up = V(0, 1, 0);
  const white = c('#fff');
  const rows = 5;
  const sides = 9;
  for (let k = 0; k < rows; k++) {
    const [lo, hi] = [k / rows, (k + 1) / rows];
    const own = boughs.filter((q) => q.t >= lo && q.t <= hi);
    const y = s.clear + (s.height - s.clear) * lo * 0.97;
    const top = b.vertex(
      V(0, y + ((s.height - s.clear) / rows) * 1.5, 0),
      up,
      white,
      SOLID.u,
      SOLID.v,
    );
    const ring = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * 6.283 + k;
      const near = own.reduce((x, q) => (Math.cos(q.a - a) > Math.cos(x.a - a) ? q : x));
      // Its top is a mere spire: under a low sun a broad one lays a round patch of shade tens of
      // metres off, with nothing near that could have thrown it.
      const r = near.len * (i % 2 ? 0.95 : 0.7) * (k === rows - 1 ? 0.4 : 1);
      // Ragged: a level rim would draw a level line across the trunk.
      const hem = y + ((s.height - s.clear) / rows) * (0.3 + 0.55 * Math.sin(i * 2.6 + k * 1.7));
      return b.vertex(V(Math.cos(a) * r, hem, Math.sin(a) * r), up, white, SOLID.u, SOLID.v);
    });
    ring.forEach((o, i) => b.index.push(top, o, ring[(i + 1) % sides]!));
  }
  return b.geometry();
}

/**
 * A hollow in a trunk: a tall, empty hole with a swollen lip of bark, opening along +z. The
 * forest's own mark (the Hollowman's chest is one): near the trail they have all opened towards it.
 */
export function hollow(seed: string, bark: readonly [lip: string, foot: string]): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  const [lip, foot] = bark.map(c) as [Color, Color];
  const sides = 18;
  const wobble = Array.from({ length: sides }, () => rng.float(0.9, 1.1));
  // Each ring: how wide, how far out of the trunk, how dark. The last five are the inside: dim wood, then nothing.
  const rings = [
    [1.62, -0.14, 0.8],
    [1.32, 0.09, 1.05],
    [1.08, 0.18, 0.9],
    [0.98, 0.165, 0.95],
    [0.84, 0.155, 0.66],
    [0.66, 0.147, 0.34],
    [0.44, 0.14, 0.05],
    [0, 0.135, 0],
  ] as const;
  rings.forEach(([w, out, tone], k) => {
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const r = w * (k < 7 ? wobble[i % sides]! : 1);
      // Narrow at the top and the foot, like a split that has been pulled open.
      const x = Math.sin(a) * 0.2 * r * (1 - 0.25 * Math.cos(a));
      const y = Math.cos(a) * 0.56 * r;
      const color = foot
        .clone()
        .lerp(lip, k > 2 ? 0.9 : 0.5 + 0.5 * Math.cos(a))
        // One side of the inside catches the light, the other lies in its own shade.
        .multiplyScalar(k > 2 ? tone * (1 + 0.7 * Math.sin(a)) : tone);
      // The grain runs up the trunk through all of it: laid round the hole it would run to its
      // middle, like rays.
      b.vertex(V(x, y, out - x * x * 1.6), V(0, 0, 1), color, x * 2 + 0.5, y * 0.7);
    }
  });
  const w = sides + 1;
  for (let k = 0; k < rings.length - 1; k++)
    for (let i = 0; i < sides; i++) {
      const o = k * w + i;
      b.quad(o, o + w, o + w + 1, o + 1);
    }
  b.smoothNormals();
  return b.geometry();
}

/** A shrub: low rounded masses to the ground. */
export function shrub(
  seed: string,
  size: number,
  colors: LeafColors,
  cell: LeafCell,
  detail: Detail = 0,
): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  const puffs: Puff[] = [];
  for (let i = 0; i < 4; i++) {
    const a = i * 2.2 + rng.float(-0.3, 0.3);
    const r = size * rng.float(0.42, 0.6);
    puffs.push({
      at: V(
        Math.cos(a) * size * 0.45 * (i ? 1 : 0),
        r * rng.float(0.55, 0.95) + (i ? 0 : size * 0.25),
        Math.sin(a) * size * 0.45 * (i ? 1 : 0),
      ),
      r,
      flat: 0.86,
    });
  }
  crown(
    b,
    rng,
    puffs,
    colors,
    {
      cell,
      size: size * 0.5,
      density: 48 / (size * size),
      wind: 0.5,
      core: 0.46,
    },
    detail,
  );
  return b.geometry();
}

/**
 * A frond near the eye: every leaflet a shape of its own where the picture of one (`frond`) has it.
 * From there a picture's edge is stairs or, sharpened, a saw; these are as smooth as a blade.
 */
function leaflets(
  b: Builder,
  rng: Rng,
  tint: (t: number, into: Color) => Color,
  f: { rib: (t: number) => Vector3; out: Vector3; side: Vector3; len: number },
): void {
  const color = new Color();
  // Along the rib and to its side, both in shares of the frond's length, and how far it hangs.
  const spot = (t: number, w: number, hang = 0) => {
    const p = f.rib(Math.min(1, t)).addScaledVector(f.side, w * f.len);
    if (t > 1) p.addScaledVector(f.out, (t - 1) * f.len * 0.7);
    p.y -= (Math.abs(w) * 0.26 + hang) * f.len;
    return p;
  };
  const vertex = (t: number, w: number, tone: number, up = 0, hang = 0) => {
    const n = V(0, 1, 0)
      .addScaledVector(f.out, 0.45 + up)
      .addScaledVector(f.side, Math.sign(w) * 0.35)
      .normalize();
    tint(0.1 + 0.8 * Math.min(1, t), color).multiplyScalar(tone);
    return b.vertex(spot(t, w, hang), n, color, SOLID.u, SOLID.v, 0.6 * Math.min(1, t));
  };
  for (let k = 0; k < FROND.pairs; k++) {
    const t = FROND.at(k);
    const reach = FROND.reach(t);
    for (const j of [-1, 1]) {
      const long = reach * rng.float(0.9, 1.08);
      const lean = 0.32 + 0.5 * t + rng.float(-0.05, 0.05);
      const wide = FROND.wide(long);
      const tone = 1 + 0.2 * t + (j < 0 ? 0.08 : 0) + rng.float(-0.09, 0.09);
      const turn = rng.float(-0.25, 0.25);
      // Narrow at the rib, broad before the middle, round to a tip that curves on along the frond.
      const point = (u: number, w: number, shade: number) =>
        vertex(
          t + long * u * (lean + 0.35 * u * u) + w * wide,
          j * (0.004 + long * u * (1 - 0.1 * u)),
          tone * shade,
          turn + w * 0.3,
          0.12 * long * u * u,
        );
      const foot = point(0, 0, 0.66);
      const [a, c] = [point(0.34, -1, 0.95), point(0.3, 1, 0.9)];
      const tip = point(1, 0, 1.26);
      // Out at the frond's end they are a few centimetres long.
      if (k > 7) {
        b.index.push(foot, a, c, a, tip, c);
        continue;
      }
      const [d, e] = [point(0.74, -0.72, 1.14), point(0.7, 0.72, 1.08)];
      b.index.push(foot, a, c, a, d, e, a, e, c, d, tip, e);
    }
  }
  // The rib, a little proud of them and paler.
  const rib = [0, 0.25, 0.5, 0.75, 1].map((t) =>
    [-1, 1].map((j) => vertex(t, j * 0.0075 * (1.05 - t), 1.35, 0, -0.004)),
  );
  for (let k = 1; k < rib.length; k++)
    b.quad(rib[k - 1]![0]!, rib[k - 1]![1]!, rib[k]![1]!, rib[k]![0]!);
}

/** A fern: fronds arching out of one crown, the young ones upright in the middle. */
export function fern(
  seed: string,
  reach: number,
  colors: LeafColors,
  detail: Detail = 0,
): BufferGeometry {
  const rng = createRng(seed);
  // Their own numbers, so that the fronds stand alike in every model.
  const own = createRng(`${seed}/leaflets`);
  const b = new Builder();
  const tint = ramp(colors);
  const color = new Color();
  const [u0, v0] = LEAF_CELL.frond;
  for (let i = 0; i < 11; i++) {
    const a = i * 2.39996 + rng.float(-0.2, 0.2);
    const rise = i < 4 ? rng.float(1.7, 2.1) : rng.float(1.05, 1.5);
    const len = reach * rng.float(0.8, 1.12) * (i < 4 ? 0.8 : 1);
    // From far off two young ones and five round them do, spread as evenly as they come.
    if (detail === 2 && ![0, 1, 5, 6, 7, 8, 9].includes(i)) continue;
    const out = V(Math.cos(a), 0, Math.sin(a));
    const side = V(-Math.sin(a), 0, Math.cos(a));
    const base = b.count;
    const rib = (t: number) =>
      V(0, len * (rise * t - 0.82 * rise * t * t), 0).addScaledVector(
        out,
        len * t * (0.95 - 0.22 * rise * (1 - t)),
      );
    if (!detail) {
      leaflets(b, own, tint, { rib, out, side, len });
      continue;
    }
    // Both bend over; the plainest is flat across, where the other hangs down on either side.
    const across = detail === 1 ? [-1, 0, 1] : [-1, 1];
    const steps = 3;
    for (let k = 0; k < steps; k++) {
      const t = k / (steps - 1);
      const mid = rib(t);
      for (const j of across) {
        const p = mid.clone().addScaledVector(side, j * len * 0.27);
        // Deep enough that one half always turns to whoever looks along it: flat, it was a bright line.
        p.y -= Math.abs(j) * len * 0.13;
        const n = V(0, 1, 0)
          .addScaledVector(out, 0.45)
          .addScaledVector(side, j * 0.35)
          .normalize();
        tint(0.1 + 0.8 * t + own.float(-0.06, 0.06), color);
        b.vertex(p, n, color, u0 + 0.004 + 0.492 * t, v0 + 0.25 + j * 0.244, 0.6 * t);
      }
    }
    const row = across.length;
    for (let k = 0; k < steps - 1; k++)
      for (let j = 0; j < row - 1; j++) {
        const o = base + k * row + j;
        b.quad(o, o + 1, o + row + 1, o + row);
      }
  }
  return b.geometry();
}

/** Curved, tapering blades from one tuft. */
export function grass(
  seed: string,
  o: {
    blades: number;
    height: number;
    width: number;
    radius: number;
    segments: number;
    root: string;
    tip: string;
  },
): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  const root = c(o.root);
  const tip = c(o.tip);
  const color = new Color();
  for (let i = 0; i < o.blades; i++) {
    const a = rng.float(0, 6.283);
    const r = Math.sqrt(rng.float(0, 1)) * o.radius;
    const from = V(Math.cos(a) * r, -0.03, Math.sin(a) * r);
    const lean = a + rng.float(-0.9, 0.9);
    const out = V(Math.cos(lean), 0, Math.sin(lean));
    const face = rng.float(0, 6.283);
    const side = V(Math.cos(face), 0, Math.sin(face));
    const h = o.height * rng.float(0.6, 1.15) * (1 - 0.35 * (r / o.radius));
    const bow = rng.float(0.18, 0.75) * h;
    const shade = rng.float(0.86, 1.14);
    const base = b.count;
    for (let k = 0; k <= o.segments; k++) {
      const t = k / o.segments;
      const w = o.width * (1 - t ** 1.6) * (0.7 + 0.6 * Math.min(1, t * 3));
      const p = from.clone().addScaledVector(out, bow * t * t);
      p.y += h * (t - 0.18 * t * t);
      const n = V(0, 1, 0).addScaledVector(out, 0.35).normalize();
      color
        .copy(root)
        .lerp(tip, t ** 1.2)
        .multiplyScalar(shade);
      if (k === o.segments) b.vertex(p, n, color, SOLID.u, SOLID.v, 0.55 * t);
      else
        for (const j of [-1, 1])
          b.vertex(
            p.clone().addScaledVector(side, (j * w) / 2),
            n,
            color,
            SOLID.u,
            SOLID.v,
            0.55 * t,
          );
    }
    for (let k = 0; k < o.segments - 1; k++) {
      const q = base + k * 2;
      b.quad(q, q + 1, q + 3, q + 2);
    }
    const q = base + (o.segments - 1) * 2;
    b.index.push(q, q + 1, q + 2);
  }
  return b.geometry();
}

/**
 * A low rosette of broad leaves: each on its stalk, widest below the middle, drawn out to a point.
 * `flat` leaves have no rib: for their shadow, and from so far off that a rib is under a pixel.
 */
export function rosette(
  seed: string,
  size: number,
  colors: LeafColors,
  steps = 9,
  flat = false,
): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  const tint = ramp(colors);
  const color = new Color();
  const near = steps > 4;
  const across = near ? [-1, -0.5, 0, 0.5, 1] : flat ? [-1, 1] : [-1, 0, 1];
  const last = across.length;
  const count = 12;
  for (let i = 0; i < count; i++) {
    const a = i * 2.39996 + rng.float(-0.15, 0.15);
    const young = 1 - i / count;
    const len = size * (0.65 + 0.5 * (i / count)) * rng.float(0.86, 1.14);
    const out = V(Math.cos(a), 0, Math.sin(a));
    const side = V(-Math.sin(a), 0, Math.cos(a));
    const rise = 0.4 + 0.7 * young;
    // Each leans a little to one side, and its edge waves at its own pace.
    const lean = rng.float(-0.12, 0.12);
    const wave = rng.float(0, 6.28);
    const tone = rng.float(-0.05, 0.05);
    const base = b.count;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const mid = V(0, 0.03 + len * (1.2 * rise * t - 0.78 * rise * t * t - 0.13 * t ** 3), 0)
        .addScaledVector(out, len * t * (1 - 0.06 * t * t))
        .addScaledVector(side, len * lean * t * t);
      const u = Math.max(0, (t - 0.1) / 0.9);
      const w = len * (0.018 + 0.74 * u ** 0.6 * (1 - u) ** 0.9) * (t === 1 ? 0 : 1);
      for (const j of across) {
        const p = mid.clone().addScaledVector(side, j * w);
        // A trough along the rib, round and not folded, with a ripple along the rim.
        p.y += j * j * w * 0.3 + Math.abs(j) ** 3 * w * 0.12 * Math.sin(t * 11 + wave + j);
        const n = V(0, 1, 0)
          .addScaledVector(side, -j * 0.42)
          .addScaledVector(out, 0.55 * t)
          .normalize();
        // Dark down in its heart, where the stalks are, and its young leaves the lightest.
        tint(0.04 + 0.5 * t + 0.2 * young + (j ? 0.1 * Math.abs(j) : 0.2 * t) + tone, color);
        b.vertex(p, n, color, SOLID.u + VEINED * j, SOLID.v + VEINED * (0.05 + 0.9 * t), 0.25 * t);
      }
    }
    for (let k = 0; k < steps; k++)
      for (let j = 0; j < last - 1; j++) {
        const o = base + k * last + j;
        // At the tip there is no width left to fill.
        if (k === steps - 1) b.index.push(o, o + 1, o + last);
        else b.quad(o, o + 1, o + last + 1, o + last);
      }
  }
  return b.geometry();
}

/** A tall flower spike (late-summer foxglove): bells on one stem over a few leaves. */
export function spike(
  seed: string,
  height: number,
  bell: string,
  leaf: LeafColors,
  detail: Detail = 0,
): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  const green = c(leaf.mid);
  // The stem leans, and bows a little under its bells.
  const stem = (t: number) => V(height * (0.1 * t + 0.13 * t * t), height * t, 0);
  tube(
    b,
    [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      at: stem(t),
      radius: 0.0135 * (1.25 - t),
      color: green,
      wind: 0.6 * t,
    })),
    detail ? 3 : 5,
  );
  const tone = c(bell);
  const pale = tone.clone().lerp(c('#ffffff'), 0.22);
  const throat = tone.clone().lerp(c('#fff1e6'), 0.62);
  const spot = tone.clone().multiplyScalar(0.28);
  const bells = 14;
  for (let i = 0; i < bells; i++) {
    const t = 0.4 + 0.58 * (i / bells);
    // Most hang to the side the stem leans to; the topmost are still buds.
    const a = 1.7 * Math.sin(i * 2.39996) + rng.float(-0.3, 0.3);
    const bud = smoothBud((t - 0.78) / 0.2);
    const long = height * 0.076 * (1.12 - 0.45 * t) * (1 - 0.45 * bud) * 1.1;
    const out = V(Math.cos(a), -0.85 - rng.float(0, 0.35), Math.sin(a)).normalize();
    const color = tone
      .clone()
      .lerp(pale, rng.float(0, 0.6))
      .lerp(green, 0.45 * bud);
    // Round at the shoulder, straight down the side, then a lip that turns out.
    const shape: readonly (readonly [along: number, wide: number, light: number])[] = detail
      ? [
          // Every bell is there, each as plain as can be: with half of them it was another flower.
          [0, 0.2, 0.72],
          [1, 0.46, 1.12],
        ]
      : [
          [0, 0.1, 0.5],
          [0.1, 0.29, 0.66],
          [0.42, 0.42, 0.84],
          [0.8, 0.4, 0.96],
          [1, 0.42 + 0.2 * (1 - bud), 1.2],
        ];
    const at = (k: number) => stem(t).addScaledVector(out, long * k);
    tube(
      b,
      // It grows out of the stem by a green cup.
      shape.map(([k, wide, light], n) => ({
        at: at(k),
        radius: long * wide,
        // On so plain a bell the cup's green would run half way down and dull it.
        color: n || detail ? color.clone().multiplyScalar(light) : green,
        wind: 0.6 * t,
      })),
      detail ? 4 : 10,
      // Four or five lobes round the mouth, the lowest the longest.
      (a, n) => (detail || n < 4 ? 1 : 1 + 0.14 * Math.cos(5 * a + i)),
    );
    if (detail || bud > 0.5) continue;
    // Looking up into it: pale, with dark spots, and deep in the middle.
    const side = V(-Math.sin(a), 0, Math.cos(a));
    const up = V().crossVectors(side, out);
    const mid = b.vertex(at(0.55), out, spot, SOLID.u, SOLID.v, 0.5);
    const ring = Array.from({ length: 9 }, (_, k) => {
      const q = (k / 8) * 6.283;
      const p = at(0.97)
        .addScaledVector(side, Math.cos(q) * long * 0.44)
        .addScaledVector(up, Math.sin(q) * long * 0.44);
      return b.vertex(p, out, k % 3 === 1 ? spot : throat, SOLID.u, SOLID.v, 0.5);
    });
    for (let k = 0; k < 8; k++) b.index.push(mid, ring[k]!, ring[k + 1]!);
  }
  for (let i = 0; i < b.uv.length; i += 2) [b.uv[i], b.uv[i + 1]] = [SOLID.u, SOLID.v];
  for (let i = 0; i < b.card.length; i += 2) [b.card[i], b.card[i + 1]] = [height, STALK];
  return b.geometry();
}
const smoothBud = (x: number): number => Math.min(1, Math.max(0, x));

/** A stone: a ball cut by planes, the cuts softened, sitting on a flat base. */
export function stone(
  seed: string,
  cuts: number,
  squash: number,
  tint: string,
  least = 0.52,
  detail = 7,
): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  const ball = new IcosahedronGeometry(1, detail);
  const planes = Array.from({ length: cuts }, () => ({
    n: V(rng.float(-1, 1), rng.float(-0.5, 1), rng.float(-1, 1)).normalize(),
    d: rng.float(least, 0.9),
  }));
  const pos = ball.attributes.position!;
  const seen = new Map<string, number>();
  const p = V();
  const base = c(tint);
  const color = new Color();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).normalize();
    const key = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
    let id = seen.get(key);
    if (id === undefined) {
      for (const q of planes) {
        const over = p.dot(q.n) - q.d;
        // Rounded where a cut meets the ball.
        if (over > -0.05) p.addScaledVector(q.n, -Math.max(0, over + 0.012 * Math.exp(-over * 30)));
      }
      p.y *= squash;
      color.copy(base).multiplyScalar(0.55 + 0.6 * Math.min(1, Math.max(0, p.y / squash + 0.55)));
      id = b.vertex(p, V(0, 1, 0), color, p.x, p.z);
      seen.set(key, id);
    }
    b.index.push(id);
  }
  b.smoothNormals();
  ball.dispose();
  return b.geometry();
}

/** Roots of a tree beside the way, over it from the tree's side (-x), half in the ground. */
export function roots(seed: string, bark: readonly [string, string]): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  const [low, high] = [c(bark[0]), c(bark[1])];
  for (let i = 0; i < 3; i++) {
    const long = rng.float(1.5, 2.6);
    const thick = rng.float(0.05, 0.085);
    const [turn, phase] = [rng.float(-0.35, 0.35), rng.float(0, 6)];
    const stops = [];
    for (let k = 0; k <= 7; k++) {
      const t = k / 7;
      stops.push({
        // Up out of the bank, over the way in low humps, and down again at the tip.
        at: V(
          -1.5 + long * t,
          thick * (0.35 + 0.5 * Math.sin(phase + t * 9)) - 0.1 * smoothTip(t),
          (i - 1) * 0.42 + turn * t * long + 0.09 * Math.sin(phase + t * 7),
        ),
        radius: thick * (1 - 0.72 * t),
        color: low.clone().lerp(high, 0.35 + 0.5 * Math.sin(Math.PI * t)),
      });
    }
    tube(b, stops, 6, undefined, 2);
  }
  return b.geometry();
}
const smoothTip = (t: number): number => Math.max(0, (t - 0.8) / 0.2) ** 2;

/** A few fallen leaves, curled and lying about: one patch to scatter. */
export function fallen(
  seed: string,
  count: number,
  radius: number,
  colors: readonly string[],
  detail: Detail = 0,
): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  const tones = colors.map(c);
  for (let i = 0; i < count; i++) {
    const a = rng.float(0, 6.283);
    const r = Math.sqrt(rng.float(0, 1)) * radius;
    const at = V(Math.cos(a) * r, 0.012, Math.sin(a) * r);
    const yaw = rng.float(0, 6.283);
    const along = V(Math.cos(yaw), rng.float(-0.12, 0.3), Math.sin(yaw)).normalize();
    const side = V(-Math.sin(yaw), rng.float(-0.25, 0.25), Math.cos(yaw)).normalize();
    const len = rng.float(0.075, 0.13);
    const wide = len * rng.float(0.26, 0.36);
    const color = tones[rng.int(0, tones.length - 1)]!.clone().multiplyScalar(
      rng.float(0.75, 1.15),
    );
    const n = V(0, 1, 0).addScaledVector(along, -0.2).normalize();
    const curl = rng.float(0.2, 0.9);
    const spot = (t: number, w: number) => {
      const p = at
        .clone()
        .addScaledVector(along, len * (t - 0.5))
        .addScaledVector(side, w * wide);
      p.y += 0.12 * curl * (t - 0.5) ** 2 + 0.012 * Math.abs(w);
      return p;
    };
    const steps = detail ? [0, 0.45, 1] : [0, 0.12, 0.3, 0.5, 0.7, 0.87, 1];
    const rows = steps.map((t) => {
      const w = Math.sin(Math.PI * t ** 0.8) ** 0.8;
      return (detail ? [-1, 1] : [-1, 0, 1]).map((k) =>
        b.vertex(
          spot(t, k * w),
          n
            .clone()
            .addScaledVector(side, -k * 0.35)
            .normalize(),
          k ? color : color.clone().multiplyScalar(0.8),
          SOLID.u,
          SOLID.v,
          0,
        ),
      );
    });
    for (let k = 1; k < rows.length; k++)
      for (let q = 0; q < rows[k]!.length - 1; q++) {
        const [u, v] = [rows[k - 1]!, rows[k]!];
        // It ends in a point at either end, where one of the two would have no width.
        if (k > 1) b.index.push(u[q]!, u[q + 1]!, v[q + 1]!);
        if (k < rows.length - 1) b.index.push(u[q]!, v[q + 1]!, v[q]!);
      }
  }
  return b.geometry();
}

/** Clover: small three-leaved heads on a cushion, a few in flower. */
export function clover(seed: string, detail: Detail = 0): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  const [low, high, white] = [c('#1f5232'), c('#5f9a4c'), c('#c3a6a4')];
  const heads = [26, 11, 6][detail]!;
  const wide = [1, 1.5, 2][detail]!;
  for (let i = 0; i < heads; i++) {
    const [a, r] = [rng.float(0, 6.28), 0.3 * Math.sqrt(rng.next())];
    const at = V(Math.cos(a) * r, rng.float(0.035, 0.085) * (1.2 - r), Math.sin(a) * r);
    const turn = rng.float(0, 6.28);
    const size = rng.float(0.026, 0.042) * wide;
    const color = low.clone().lerp(high, rng.float(0.3, 1));
    const middle = b.vertex(
      at,
      V(0, 1, 0),
      color.clone().multiplyScalar(0.55),
      SOLID.u,
      SOLID.v,
      0.15,
    );
    for (let k = 0; k < 3; k++) {
      const t = turn + k * 2.094;
      const p = (off: number, out: number, up: number) =>
        b.vertex(
          at
            .clone()
            .add(V(Math.cos(t + off) * size * out, up * size, Math.sin(t + off) * size * out)),
          V(Math.cos(t) * 0.3, 1, Math.sin(t) * 0.3).normalize(),
          color,
          SOLID.u,
          SOLID.v,
          0.15,
        );
      b.quad(middle, p(0.62, 0.85, 0.28), p(0, 1.05, 0.16), p(-0.62, 0.85, 0.28));
    }
    if (detail || i % 9) continue;
    const top = at.clone().add(V(0.01, 0.055, 0));
    for (let k = 0; k < 4; k++) {
      const t = turn + k * 1.571;
      const q = [0, 1.571].map((o) =>
        b.vertex(
          top.clone().add(V(Math.cos(t + o) * 0.012, -0.004, Math.sin(t + o) * 0.012)),
          V(Math.cos(t), 0.6, Math.sin(t)).normalize(),
          white,
          SOLID.u,
          SOLID.v,
          0.2,
        ),
      );
      const tip = b.vertex(
        top.clone().add(V(0, 0.011, 0)),
        V(0, 1, 0),
        white,
        SOLID.u,
        SOLID.v,
        0.2,
      );
      b.index.push(q[0]!, tip, q[1]!);
    }
  }
  return b.geometry();
}

/** Dead twigs dropped from above, lying across each other: crooked, forked, thin at the tip. */
export function twigs(seed: string, detail: Detail = 0): BufferGeometry {
  const rng = createRng(seed);
  const b = new Builder();
  for (let i = 0; i < [6, 4, 2][detail]!; i++) {
    const a = rng.float(0, 6.28);
    const long = rng.float(0.12, 0.34);
    const mid = V(rng.float(-0.2, 0.2), rng.float(0.015, 0.04), rng.float(-0.2, 0.2));
    const dir = V(Math.cos(a), rng.float(-0.04, 0.1), Math.sin(a));
    const side = V(-dir.z, 0, dir.x);
    const color = c('#6e5a48').lerp(c('#a39077'), rng.next());
    const radius = rng.float(0.005, 0.011);
    // It changes direction at each old bud, one way and then the other.
    const kinks = [-1, -0.55, -0.12, 0.38, 0.72, 1].map((t, k) => ({
      t,
      off: (k % 2 ? 1 : -1) * rng.float(0.015, 0.085) * long,
      up: rng.float(-0.012, 0.022),
    }));
    const bow = rng.float(-0.4, 0.4) * long;
    const spot = (k: number) => {
      const { t, off, up } = kinks[k]!;
      return mid
        .clone()
        .addScaledVector(dir, long * t)
        .addScaledVector(side, off + bow * (1 - t * t))
        .add(V(0, up, 0));
    };
    const limb = (points: readonly Vector3[], thick: number) =>
      tube(
        b,
        points.map((at, k) => ({
          at,
          radius: thick * (1 - (0.78 * k) / (points.length - 1)),
          color,
        })),
        detail ? 3 : 4,
      );
    limb(
      (detail === 0 ? [0, 1, 2, 3, 4, 5] : detail === 1 ? [0, 2, 3, 5] : [0, 2, 5]).map(spot),
      radius * 1.3,
    );
    // A side shoot from one of the bends, broken off short on some.
    const [from, turn, far] = [rng.int(1, 3), rng.next() < 0.5 ? -1 : 1, rng.float(0.25, 0.6)];
    if (detail === 2) continue;
    const root = spot(from);
    const grow = dir.clone().addScaledVector(side, turn * 0.65);
    limb(
      (detail ? [0, 1] : [0, 0.5, 1]).map((t) =>
        root
          .clone()
          .addScaledVector(grow, long * far * t)
          .addScaledVector(side, -turn * 0.25 * long * far * t * t),
      ),
      radius * 0.75,
    );
  }
  return b.geometry();
}
