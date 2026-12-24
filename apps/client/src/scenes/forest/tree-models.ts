import type { LeafShape, TreeSpeciesDef } from '@fch/content';
import { createRng, type Rng } from '@fch/shared';
import { type BufferGeometry, Color, Vector3 } from 'three';
import { shade } from '../flora/mesh-builder';
import { buildTreeGeometry } from '../flora/tree-geometry';
import { CELL, type ForestAtlas, type ForestCell, foliageTint } from './cards';
import { FoliageBuilder } from './foliage-builder';

/**
 * The living forest's trees (#259): a trunk, limbs and branches grown in 3D from a species'
 * content (crown form, colours, perches), carrying leaf clusters or needle boughs. The same
 * skeleton stands bare and gnarled in withered rings. One unit tall, trunk base at the origin;
 * every perch has a limb through it.
 *
 * Detail 0 is for trees near the camera; 1, with a few hundred triangles, is for the middle
 * distance and for every tree's shadow. Further out trees are billboards baked from detail 0.
 */
export type TreeDetail = 0 | 1;

export type ForestSpecies = Pick<
  TreeSpeciesDef,
  | 'id'
  | 'kind'
  | 'height'
  | 'trunkRadius'
  | 'crown'
  | 'colors'
  | 'leafRetention'
  | 'perches'
  | 'leafShape'
>;

const UP = new Vector3(0, 1, 0);
const TAU = Math.PI * 2;
/** The golden angle: successive limbs never line up above each other. */
const GOLDEN = 2.399963;

const LEAF_CELLS: Record<LeafShape, ForestCell> = {
  MAPLE: CELL.MAPLE,
  OAK: CELL.OAK,
  OVATE: CELL.OVATE,
};

/** The atlas a species' cards come from. */
export function atlasOf(s: Pick<TreeSpeciesDef, 'kind'>): ForestAtlas {
  return s.kind === 'CONIFER' ? 'needles' : 'canopy';
}

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};
const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);
const jitter = (rng: Rng, k: number) =>
  v3(rng.float(-1, 1), rng.float(-1, 1), rng.float(-1, 1)).multiplyScalar(k);

function perpendicular(d: Vector3, roll: number): Vector3 {
  const side = v3(-d.z, 0, d.x);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize();
  const other = new Vector3().crossVectors(side, d).normalize();
  return side.multiplyScalar(Math.cos(roll)).addScaledVector(other, Math.sin(roll));
}

/** Point and direction at `t` (0..1) along a polyline. */
function along(path: readonly Vector3[], t: number): { p: Vector3; d: Vector3 } {
  const at = Math.min(0.999, Math.max(0, t)) * (path.length - 1);
  const i = Math.floor(at);
  const a = path[i]!;
  const b = path[i + 1]!;
  return { p: a.clone().lerp(b, at - i), d: b.clone().sub(a).normalize() };
}

function onTrunk(path: readonly Vector3[], y: number): Vector3 {
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    if (y <= b.y) return a.clone().lerp(b, (y - a.y) / Math.max(1e-6, b.y - a.y));
  }
  return path[path.length - 1]!.clone();
}

/** Half-width of a hardwood crown at height `y`, as a rounded profile per form. */
function envelope(s: ForestSpecies, y: number): number {
  const { form, base, width } = s.crown;
  const widest =
    { SPREADING: 0.36, ROUND: 0.45, VASE: 0.62, UPRIGHT: 0.4 }[form as 'ROUND'] ?? 0.45;
  const t = (y - base * 0.92) / (1 - base * 0.92);
  if (t <= 0 || t >= 1) return 0;
  const k = t < widest ? (widest - t) / widest : (t - widest) / (1 - widest);
  return width * Math.sqrt(Math.max(0, 1 - k * k));
}

class TreeGrower {
  readonly b = new FoliageBuilder();
  readonly rng: Rng;
  readonly bark: Color;
  readonly r0: number;
  readonly near: boolean;
  readonly s: ForestSpecies;
  readonly withered: boolean;
  constructor(s: ForestSpecies, detail: TreeDetail, withered: boolean) {
    this.s = s;
    this.withered = withered;
    this.near = detail === 0;
    this.rng = createRng(`forest-model/${s.id}`);
    // The bark scan is mid brown: a content colour tints it, and dead wood bleaches to grey.
    const c = new Color(s.colors.bark);
    const l = Math.max(0.02, (c.r + c.g + c.b) / 3);
    this.bark = withered
      ? new Color(1.15, 1.12, 1.08).multiplyScalar(0.75 + l * 2)
      : c
          .clone()
          .multiplyScalar(1 / Math.max(0.035, l))
          .lerp(new Color(1, 1, 1), 0.5)
          .multiplyScalar(0.72 + l * 4.5);
    this.r0 = s.trunkRadius / ((s.height[0] + s.height[1]) / 2);
  }

  /** Trunk with a root flare, a slight S-bend and a taper to `topRadius`. */
  trunk(top: number, topRadius: number): Vector3[] {
    const { rng, r0 } = this;
    const lean = rng.float(0, TAU);
    const k = this.withered ? 0.045 : 0.018;
    const n = this.near ? 9 : 4;
    const path: Vector3[] = [];
    const radii: number[] = [];
    for (let i = 0; i <= n; i++) {
      // Rings crowd the base, where the flare is and the player stands.
      const t = Math.pow(i / n, 1.5);
      const off = Math.sin(t * Math.PI * 1.6) * k * (this.near ? 1 : 0.95);
      path.push(v3(Math.cos(lean) * off, t * top - (i === 0 ? 0.012 : 0), Math.sin(lean) * off));
      const flare = 0.95 * Math.exp(-t * top * 30);
      radii.push((r0 + (topRadius - r0) * Math.pow(t, 0.85)) * (1 + flare));
    }
    // Moss and shade gather at the foot.
    this.b.tube(path, radii, this.near ? 11 : 5, (t) =>
      this.withered
        ? this.bark
        : new Color(0.55, 0.66, 0.4).multiply(this.bark).lerp(this.bark, smooth(t * 5)),
    );
    this.roots();
    return path;
  }

  /**
   * The dark, solid heart of a living crown: `radius(y)` wide between `from` and `to`. It reads as
   * the depth of the crown between the leaves, and it hides every card on the far side, which
   * would otherwise all be shaded: leaf layers are what a phone's GPU pays most for (#259).
   */
  core(from: number, to: number, radius: (y: number) => number): void {
    const n = this.near ? 6 : 4;
    const path: Vector3[] = [];
    const radii: number[] = [];
    for (let i = 0; i <= n; i++) {
      const y = from + ((to - from) * i) / n;
      path.push(v3(0, y, 0).add(jitter(this.rng, 0.008)));
      // Narrow at the bottom, so from below it hides behind the lowest leaves.
      const open = smooth(i / n / 0.65);
      radii.push(i === 0 || i === n ? 0.002 : radius(y) * open * this.rng.float(0.9, 1.1));
    }
    const tint = foliageTint(this.s.colors.foliage ?? '#2c451f');
    // No bark grain: stretched over the core it read as a fan of green streaks from close by.
    this.b.tube(
      path,
      radii,
      this.near ? 8 : 5,
      (t) => new Color(0.6 * tint.r, 1.2 * tint.g, 0.55 * tint.b).multiplyScalar(0.3 + 0.7 * t),
      false,
    );
  }

  /** Surface roots running out from the foot, so a trunk grips the ground instead of ending at it. */
  roots(): void {
    if (!this.near) return;
    const turn = this.rng.float(0, TAU);
    for (let i = 0; i < 5; i++) {
      const th = turn + (i / 5) * TAU + this.rng.float(-0.35, 0.35);
      const d = v3(Math.cos(th), 0, Math.sin(th));
      const reach = this.r0 * this.rng.float(3, 5);
      const at = (k: number, y: number) =>
        d
          .clone()
          .multiplyScalar(k)
          .add(v3(0, y, 0));
      this.b.tube(
        [
          at(this.r0 * 0.7, this.r0 * 1.5),
          at(reach * 0.5, this.r0 * 0.28),
          at(reach, -this.r0 * 0.35),
        ],
        [this.r0 * 0.5, this.r0 * 0.3, this.r0 * 0.1],
        5,
        this.withered ? this.bark : new Color(0.6, 0.68, 0.45).multiply(this.bark),
      );
    }
  }

  /** A limb from `from`, passing through `to` and running on a little, curving up as it goes. */
  limb(
    from: Vector3,
    to: Vector3,
    r: number,
    sides: number,
    n: number,
    tip = 0.14,
    bark: Color | ((t: number) => Color) = this.bark,
  ): Vector3[] {
    const { rng } = this;
    const run = to.clone().sub(from);
    const len = run.length();
    const side = perpendicular(run.clone().normalize(), rng.float(0, TAU));
    const wander = len * rng.float(0.04, 0.1) * (this.withered ? 2.1 : 1);
    const path: Vector3[] = [];
    const radii: number[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = from.clone().addScaledVector(run, t * 1.1);
      p.addScaledVector(UP, -Math.sin(Math.min(1, t * 1.1) * Math.PI) * len * 0.07);
      p.addScaledVector(side, Math.sin(Math.min(1, t * 1.1) * TAU) * wander * 0.6);
      if (i > 0 && i < n && this.withered) p.add(jitter(rng, len * 0.035));
      path.push(p);
      radii.push(r * (tip + (1 - tip) * Math.pow(1 - t, 0.9)));
    }
    this.b.tube(path, radii, sides, bark);
    return path;
  }
}

/** Hardwoods in full leaf, or bare and gnarled. */
function hardwood(g: TreeGrower): void {
  const { s, rng, near, r0, withered, b } = g;
  const { form, base, limbs, width } = s.crown;
  const top = form === 'SPREADING' ? 0.8 : form === 'UPRIGHT' ? 0.97 : 0.88;
  const path = g.trunk(top, r0 * 0.2);
  const heart = v3(0, base + (1 - base) * 0.36, 0);
  const tint = foliageTint(s.colors.foliage ?? '#46652a');
  const cell = LEAF_CELLS[s.leafShape ?? 'OVATE'];

  const normal = (p: Vector3) => {
    const n = p.clone().sub(heart);
    n.y = n.y * 0.8 + width * 0.3;
    return n;
  };
  /** Crown shading baked per vertex: dark inside and underneath, bright on the outside. */
  const lit = (tone: number, warm: number) => (p: Vector3) => {
    const reach = Math.max(0.05, envelope(s, Math.min(0.97, Math.max(base + 0.02, p.y))));
    const out = Math.min(1.1, Math.hypot(p.x, p.z) / reach);
    const high = smooth((p.y - base) / (1 - base));
    const ao = 0.3 + 0.7 * Math.max(Math.pow(out, 1.6), high * high * 0.9);
    const k = ao * (0.72 + 0.34 * high) * tone;
    return new Color(tint.r * k * (1 + warm), tint.g * k, tint.b * k * (1 - warm));
  };
  const size = near ? 0.105 + width * 0.09 : 0.2 + width * 0.13;
  /** A leaf cluster along `dir`; `face` turns its flat side that way (within a loose tilt). */
  const leaves = (at: Vector3, dir: Vector3, k = 1, face?: Vector3) => {
    const d = dir
      .clone()
      .add(jitter(rng, face ? 0.2 : 0.45))
      .normalize();
    const l = size * k * rng.float(0.82, 1.18);
    const from = at.clone().addScaledVector(d, -l * 0.3);
    b.leafCard({
      cell,
      base: from,
      tip: from.clone().addScaledVector(d, l),
      across: face
        ? new Vector3().crossVectors(face, d).add(jitter(rng, 0.38)).normalize()
        : perpendicular(d, rng.float(0, Math.PI)),
      width: l * 1.05,
      color: lit(rng.float(0.82, 1.2), rng.float(-0.06, 0.14)),
      normal,
    });
  };
  const twigs = (at: Vector3, dir: Vector3, k = 1) => {
    const roll = rng.float(0, Math.PI);
    for (const turn of near ? [0, Math.PI / 2] : [0]) {
      const d = dir.clone().add(jitter(rng, 0.3)).normalize();
      const l = (near ? 0.13 : 0.2) * k * rng.float(0.8, 1.2);
      b.leafCard({
        cell: CELL.TWIGS,
        base: at.clone().addScaledVector(d, -l * 0.1),
        tip: at.clone().addScaledVector(d, l),
        across: perpendicular(d, roll + turn),
        width: l * 0.95,
        color: () => new Color(0.42, 0.4, 0.38),
        normal,
      });
    }
  };

  const shaded = g.bark.clone().multiplyScalar(0.28);
  const ends = s.perches.map((p) => v3(p.at[0], p.at[1], p.at[2]));
  const extra = near ? limbs + 3 : Math.max(2, limbs - 2);
  const turn = rng.float(0, TAU);
  for (let i = 0; i < extra; i++) {
    const y = base + (1 - base) * (0.16 + (0.74 * (i + 0.5)) / extra);
    const r = envelope(s, y) * (withered ? rng.float(0.62, 0.86) : rng.float(0.5, 0.7));
    const th = turn + i * GOLDEN;
    ends.push(v3(Math.cos(th) * r, y, Math.sin(th) * r));
  }
  for (const end of ends) {
    const reach = Math.hypot(end.x, end.z);
    const drop = form === 'SPREADING' ? 0.4 : form === 'UPRIGHT' ? 0.7 : 0.75;
    const y0 = Math.max(base * 0.85, Math.min(top - 0.04, end.y - 0.04 - reach * drop));
    const from = onTrunk(path, y0);
    const thick = r0 * (0.24 + 0.3 * (1 - y0)) * (0.7 + reach / Math.max(0.05, width) / 3);
    // In leaf, wood darkens as it runs into the crown: lit bare branches read as brooms.
    const wood = withered
      ? g.bark
      : (t: number) => g.bark.clone().multiplyScalar(1 - 0.72 * smooth(t * 2));
    const main = g.limb(from, end, thick, near ? 6 : 3, near ? 6 : 3, 0.14, wood);
    const count = near ? (withered ? 6 : 5) : withered ? 3 : 0;
    for (let k = 0; k < count; k++) {
      const { p, d } = along(main, 0.35 + (0.6 * (k + rng.next())) / count);
      const outward = v3(p.x, 0, p.z);
      if (outward.lengthSq() > 1e-6) outward.normalize();
      const dir = d
        .clone()
        .multiplyScalar(0.7)
        .add(perpendicular(d, k * GOLDEN + rng.float(-0.4, 0.4)).multiplyScalar(0.8))
        .addScaledVector(outward, 0.25)
        .add(v3(0, 0.35, 0))
        .normalize();
      const len = (withered ? 0.07 + reach * 0.32 : 0.045 + reach * 0.2) * rng.float(0.75, 1.25);
      const sub = near
        ? g.limb(
            p,
            p.clone().addScaledVector(dir, len),
            thick * 0.34,
            4,
            3,
            0.2,
            withered ? g.bark : shaded,
          )
        : [p, p.clone().addScaledVector(dir, len)];
      if (withered) {
        twigs(along(sub, 0.55).p, dir, 0.85);
        twigs(sub[sub.length - 1]!, dir);
      } else {
        // The cluster sits over its twig, not beyond it, so no bare fan of twigs shows.
        const end = along(sub, 0.6).p;
        leaves(end, dir, 1, normal(end).normalize());
      }
    }
    const tip = along(main, 0.98);
    if (withered) twigs(tip.p, tip.d, 1.25);
    else for (let k = 0; k < 2; k++) leaves(tip.p, tip.d);
  }
  if (withered) {
    twigs(path[path.length - 1]!, UP, 1.4);
    return;
  }
  // The closed outer canopy: clusters over the whole crown, so the sky shows only in gaps.
  // Only near trees have a heart: from afar it would show as a dark facet between fewer leaves.
  if (near) {
    const [from, to] = [base + (1 - base) * 0.52, top + (1 - top) * 0.2];
    const wide = (y: number) => envelope(s, y) * 0.3;
    g.core(from, to, wide);
    // Shaded leaves clad it, so from inside the crown it is foliage and not a smooth shape.
    // Most hang on its lower half, which is what a player looking up sees.
    for (let i = 0; i < 26; i++) {
      const t = Math.pow((i + 0.5) / 26, 1.5);
      const y = from + (to - from) * (0.04 + 0.8 * t);
      const out = v3(Math.cos(i * GOLDEN), -1.1 + t, Math.sin(i * GOLDEN)).normalize();
      const p = v3(out.x, 0, out.z)
        .normalize()
        .multiplyScalar(wide(y) * (0.5 + 0.65 * smooth(t * 2.5)));
      leaves(p.setY(y), perpendicular(out, rng.float(0, TAU)), 1.15, out);
    }
  }
  const shell = near ? 110 : 46;
  for (let i = 0; i < shell; i++) {
    const t = (i + 0.5) / shell;
    const th0 = i * GOLDEN;
    const y = base + (1 - base) * (0.05 + 0.92 * Math.pow(t, 0.85));
    const lobes = 1 + 0.16 * Math.sin(th0 * 3 + y * 11 + turn) + 0.12 * Math.sin(th0 * 5 - y * 23);
    const r = envelope(s, y) * lobes * rng.float(0.66, 0.98);
    const th = th0 + rng.float(-0.3, 0.3);
    const p = v3(Math.cos(th) * r, y, Math.sin(th) * r);
    const out = normal(p).normalize();
    // Clusters face outwards, but loosely: laid along the crown's surface they would all turn
    // edge-on together at its sides and smear into streaks. A few stand out of the outline.
    const face = out.clone().add(jitter(rng, 0.75)).normalize();
    if (i % 6) leaves(p, perpendicular(face, rng.float(0, TAU)), 1.08, face);
    else leaves(p, out, 1);
  }
}

/** A needle bough: a card folded along its stem, so it has depth from the side and from below. */
function bough(
  g: TreeGrower,
  cell: ForestCell,
  from: Vector3,
  tip: Vector3,
  width: number,
  droop: number,
  color: (p: Vector3) => Color,
  normal: (p: Vector3) => Vector3,
): void {
  const d = tip.clone().sub(from);
  const len = d.length();
  d.normalize();
  const side = perpendicular(d, 0);
  const up = new Vector3().crossVectors(side, d).normalize();
  if (up.y < 0) up.negate();
  const bend = (t: number) => v3(0, -(t * t) * len * droop + Math.sin(t * Math.PI) * len * 0.05, 0);
  for (const half of [-1, 1] as const) {
    // The two wings hang a little below the stem.
    const across = side
      .clone()
      .multiplyScalar(0.92)
      .addScaledVector(up, -0.4 * half);
    g.b.leafCard({
      cell,
      base: from,
      tip,
      across,
      width,
      half,
      rows: 3,
      bend,
      color,
      normal,
    });
  }
}

function conifer(g: TreeGrower): void {
  const { s, rng, near, r0, withered, b } = g;
  const { form, base, width, limbs } = s.crown;
  const tint = foliageTint(s.colors.foliage ?? '#213a26');
  const path = g.trunk(0.985, r0 * 0.08);
  const normal = (p: Vector3) => v3(p.x, width * 0.55, p.z);
  const lit = (tone: number) => (p: Vector3) => {
    const t = Math.max(0, (p.y - base) / (1 - base));
    const reach = Math.max(0.03, width * (1 - t));
    const out = Math.min(1.1, Math.hypot(p.x, p.z) / reach);
    const k = (0.4 + 0.75 * Math.pow(out, 1.3)) * tone * (0.82 + 0.25 * t);
    return tint.clone().multiplyScalar(k);
  };
  const bare = () => new Color(0.4, 0.38, 0.36);

  if (form === 'TUFTED') {
    // White pine: a long trunk, then layered level limbs carrying soft needle tufts.
    const spots = s.perches.map((p) => v3(p.at[0], p.at[1], p.at[2]));
    const extra = near ? limbs + 9 : limbs + 2;
    for (let i = 0; i < extra; i++) {
      const t = (i + 0.3) / extra;
      const r = width * (1 - t * 0.62) * rng.float(0.7, 1);
      const th = i * GOLDEN + rng.float(-0.3, 0.3);
      spots.push(v3(Math.cos(th) * r, base * 0.92 + (1 - base * 0.92) * t, Math.sin(th) * r));
    }
    // Its crown is open: light reaches the inner tufts, so they are not baked near black.
    const pineLit = (p: Vector3) => {
      const out = Math.min(1, Math.hypot(p.x, p.z) / width);
      return tint.clone().multiplyScalar(0.74 + 0.3 * out);
    };
    for (const p of spots) {
      const reach = Math.hypot(p.x, p.z);
      const from = onTrunk(path, Math.max(base * 0.8, p.y - 0.02 - reach * 0.12));
      const limb = g.limb(from, p, r0 * 0.24, near ? 4 : 3, near ? 4 : 2, 0.2);
      const clumps = near ? 5 : 3;
      for (let c = 0; c < clumps; c++) {
        const { p: at, d } = along(limb, 0.3 + (0.69 * (c + 1)) / clumps);
        // Flat sprays layered along the limb (seen from below, as a pine mostly is), and one card
        // in four on edge to give the layer depth from the side.
        const cards = near ? 4 : 2;
        const roll = rng.float(0, Math.PI);
        for (let k = 0; k < cards; k++) {
          const dir = d
            .clone()
            .multiplyScalar(0.8)
            .add(perpendicular(d, roll + k * GOLDEN).multiplyScalar(k % 2 ? 0.55 : 0.7))
            .setY(rng.float(-0.05, 0.35))
            .normalize();
          const l = width * (near ? 0.34 : 0.55) * rng.float(0.8, 1.15);
          b.leafCard({
            cell: withered ? CELL.NEEDLE_TWIGS : CELL.PINE,
            base: at.clone().addScaledVector(dir, -l * 0.45),
            tip: at.clone().addScaledVector(dir, l * 0.6),
            across: perpendicular(dir, k % 4 === 1 ? Math.PI / 2 : rng.float(-0.35, 0.35)),
            width: l,
            color: withered ? bare : pineLit,
            normal,
          });
        }
      }
    }
    return;
  }

  // Dead lower stubs, and a limb through every perch.
  for (const p of s.perches) {
    const end = v3(p.at[0], p.at[1], p.at[2]);
    if (Math.hypot(end.x, end.z) < 0.02) continue;
    g.limb(onTrunk(path, end.y - 0.02), end, r0 * 0.2, near ? 4 : 3, 2, 0.2);
  }
  const drooping = form === 'DROOPING';
  const cell = withered ? CELL.NEEDLE_TWIGS : drooping ? CELL.HEMLOCK : CELL.SPRUCE;
  const tiers = near ? Math.round(limbs * 1.2) : Math.round(limbs * 1.5);
  const droop = drooping ? 0.32 : 0.2;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    // Whorls crowd together towards the top.
    const y = base + (1 - base) * (1 - Math.pow(1 - t, 1.25));
    const r = width * Math.pow(1 - t, drooping ? 0.72 : 0.86) + 0.02;
    const count = Math.max(near ? 4 : 3, Math.round((near ? 6 : 5) * (0.45 + (0.55 * r) / width)));
    for (let k = 0; k < count; k++) {
      if (withered && rng.next() < 0.2) continue;
      const th = i * GOLDEN + (k / count) * TAU + rng.float(-0.22, 0.22);
      const reach = r * rng.float(0.8, 1.14) * (withered ? 0.75 : 1);
      const from = onTrunk(path, y + rng.float(-0.4, 0.4) * ((1 - base) / tiers));
      const rise = (0.28 - 0.42 * (1 - t)) * reach;
      const tip = from.clone().add(v3(Math.cos(th) * reach, rise, Math.sin(th) * reach));
      const wide = reach * (near ? 0.82 : 1.15) + (near ? 0.015 : 0.03);
      bough(g, cell, from, tip, wide, droop, withered ? bare : lit(rng.float(0.85, 1.2)), normal);
      // From afar the flat boughs are seen edge-on and vanish: every other one also hangs a spray,
      // shaded, that fills the crown's outline from the side.
      if (!near && !withered && k % 2 === 0)
        b.leafCard({
          cell,
          base: from,
          tip: tip.clone().add(v3(0, -0.25 * reach, 0)),
          across: v3(0, 1, 0),
          width: reach * 0.9 + 0.03,
          color: lit(0.7),
          normal,
        });
    }
  }
  // The leader.
  const crownTop = onTrunk(path, 0.955);
  for (const roll of [0, Math.PI / 2])
    b.leafCard({
      cell,
      base: crownTop,
      tip: v3(drooping ? 0.03 : 0.004, 1.01, 0),
      across: v3(Math.cos(roll), 0, Math.sin(roll)),
      width: 0.03,
      color: withered ? bare : lit(1.1),
      normal,
    });
}

/** Build a species' model (one unit tall). Snags are dead wherever they stand. */
export function buildForestTree(
  s: ForestSpecies,
  detail: TreeDetail,
  withered = false,
): BufferGeometry {
  if (s.kind === 'SNAG') return buildTreeGeometry(snagOnScan(s), detail);
  const g = new TreeGrower(s, detail, withered);
  if (s.kind === 'CONIFER') conifer(g);
  else hardwood(g);
  return g.b.build();
}

/**
 * What a living tree casts its shadow with: the trunk and loose solid flakes through the crown, so
 * light still falls through the gaps. Solid and few: the leaf cards' own cut-outs cost several
 * times as much to draw into the shadow map, for a shadow that is blurred anyway.
 */
export function buildShadowTree(s: ForestSpecies): BufferGeometry {
  const g = new TreeGrower(s, 1, false);
  const { rng, b, r0 } = g;
  const { base, width, form } = s.crown;
  const conical = s.kind === 'CONIFER' && form !== 'TUFTED';
  g.trunk(0.96, r0 * 0.2);
  const flakes = form === 'TUFTED' ? 34 : 60;
  for (let i = 0; i < flakes; i++) {
    const t = (i + 0.5) / flakes;
    const y = base + (1 - base) * (conical ? 1 - Math.pow(1 - t, 0.62) : 0.06 + 0.88 * t);
    const reach = conical
      ? width * Math.pow(1 - (y - base) / (1 - base), 0.8)
      : form === 'TUFTED'
        ? width * (1 - t * 0.5)
        : envelope(s, y);
    const r = reach * Math.sqrt(rng.float(0.05, 0.95));
    const th = i * GOLDEN;
    const at = v3(Math.cos(th) * r, y, Math.sin(th) * r);
    const d = perpendicular(UP, rng.float(0, TAU))
      .add(v3(0, rng.float(-0.6, 0.6), 0))
      .normalize();
    const l = width * (form === 'TUFTED' ? rng.float(0.1, 0.18) : rng.float(0.16, 0.3));
    const side = perpendicular(d, rng.float(-0.6, 0.6)).multiplyScalar(l * 0.7);
    b.flake(
      at.clone().addScaledVector(d, -l),
      at.clone().add(side),
      at.clone().addScaledVector(d, l),
      at.clone().sub(side),
      g.bark,
    );
  }
  return b.build();
}

/** Snag bark colours are written for near-white procedural bark; the scan is darker. */
function snagOnScan(s: ForestSpecies): ForestSpecies {
  const c = shade(new Color(s.colors.bark), 1.6).multiplyScalar(2.2);
  const hex = `#${new Color(Math.min(1, c.r), Math.min(1, c.g), Math.min(1, c.b)).getHexString()}`;
  return { ...s, colors: { ...s.colors, bark: hex } };
}
