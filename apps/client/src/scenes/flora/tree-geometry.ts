import type { TreeSpeciesDef } from '@fch/content';
import { createRng, type Rng } from '@fch/shared';
import { type BufferGeometry, Color, Vector3 } from 'three';
import { MeshBuilder, shade } from './mesh-builder';
import { CARD } from './textures';

/**
 * Placeholder tree models, built from a species' content (crown form, colours, perches) so
 * each species has its own silhouette: conifers whose crowns are layered, alpha-tested needle
 * sprays on whorls of branches (spire, tiered, drooping hemlock, ragged tufted pine), bare
 * late-autumn hardwoods with open spreading limbs and a few clinging dead-leaf cards, and
 * broken snags. Bark is a textured tube (`materials.ts`). Every model is one unit tall with its trunk base at the
 * origin; instances scale it by the tree's height, which also gives the trunk the collider's
 * radius. Every perch gets a limb through it, so creatures placed there sit on a branch.
 *
 * Detail levels: 0 (near: 1–3k triangles, the art-direction tree budget), 1 (mid: a few
 * hundred). The far level is a billboard impostor baked from level 0 (`impostor.ts`).
 */
export type TreeLod = 0 | 1;

type Species = Pick<
  TreeSpeciesDef,
  'id' | 'kind' | 'height' | 'trunkRadius' | 'crown' | 'colors' | 'leafRetention' | 'perches'
>;

const UP = new Vector3(0, 1, 0);

/** Trunk radius at the base for a one-unit-tall tree. */
function baseRadius(s: Species): number {
  return s.trunkRadius / ((s.height[0] + s.height[1]) / 2);
}

function barkShader(bark: Color): (t: number) => Color {
  const dark = shade(bark, -1.2);
  return (t) => dark.clone().lerp(bark, Math.min(1, t * 2.5));
}

/** A gently bent trunk from the ground to `top`, with a root flare. */
function trunk(
  b: MeshBuilder,
  s: Species,
  top: number,
  topRadius: number,
  sides: number,
  rng: Rng,
): Vector3[] {
  const r0 = baseRadius(s);
  const lean = new Vector3(rng.float(-1, 1), 0, rng.float(-1, 1)).multiplyScalar(0.012);
  const n = sides > 6 ? 8 : 3;
  const path: Vector3[] = [];
  const radii: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const bend = Math.sin(t * Math.PI) * 0.6 + t * t;
    path.push(new Vector3(lean.x * bend * 8, t * top, lean.z * bend * 8));
    radii.push(i === 0 ? r0 * 1.35 : r0 + (topRadius - r0) * Math.pow(t, 0.8));
  }
  b.tube(path, radii, sides, barkShader(new Color(s.colors.bark)));
  return path;
}

/** The point on the trunk path at height y. */
function onTrunk(path: readonly Vector3[], y: number): Vector3 {
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i] as Vector3;
    const c = path[i + 1] as Vector3;
    if (y <= c.y) return a.clone().lerp(c, (y - a.y) / Math.max(1e-6, c.y - a.y));
  }
  return (path[path.length - 1] as Vector3).clone();
}

interface LimbOpts {
  sides: number;
  /** Secondary branches per limb, and twigs per secondary. */
  branches: number;
  twigs: number;
  leaves: { color: Color; chance: number } | null;
}

/**
 * A limb from the trunk at `from` out to `to` (and a little beyond), arching up then out,
 * with secondary branches and twigs on its outer half.
 */
function limb(
  b: MeshBuilder,
  from: Vector3,
  to: Vector3,
  r: number,
  bark: Color,
  opts: LimbOpts,
  rng: Rng,
): void {
  const dir = new Vector3().subVectors(to, from);
  const len = dir.length();
  dir.normalize();
  const out = new Vector3(dir.x, 0, dir.z).normalize();
  const side = new Vector3(-out.z, 0, out.x);
  // A gently curving, unevenly tapering limb: it arches up, wanders sideways and kinks a little,
  // instead of straight segments meeting at sharp angles.
  const arch = len * rng.float(0.05, 0.12);
  const wander = len * rng.float(-0.06, 0.06);
  const n = opts.sides > 3 ? 6 : 4;
  const path: Vector3[] = [];
  const radii: number[] = [];
  const falloff = rng.float(0.75, 1.25);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const reach = t * 1.22; // the tip runs on a little past `to`
    const p = from.clone().lerp(to, reach);
    p.addScaledVector(UP, Math.sin(Math.min(1, t * 1.1) * Math.PI) * arch - t * t * len * 0.05);
    p.addScaledVector(side, Math.sin(t * Math.PI) * wander);
    if (i > 0 && i < n)
      p.add(
        new Vector3(rng.float(-1, 1), rng.float(-1, 1), rng.float(-1, 1)).multiplyScalar(
          len * 0.015,
        ),
      );
    path.push(p);
    radii.push(r * Math.max(0.1, Math.pow(1 - t * 0.88, falloff)));
  }
  b.tube(path, radii, opts.sides, bark);
  const twigBark = shade(bark, -0.2);
  for (let k = 0; k < opts.branches; k++) {
    const at = rng.float(0.4, 0.85) * (path.length - 1);
    const seg = Math.min(path.length - 2, Math.floor(at));
    const base = (path[seg] as Vector3).clone().lerp(path[seg + 1] as Vector3, at - seg);
    const bdir = new Vector3(
      out.x + rng.float(-0.9, 0.9),
      rng.float(0.2, 0.9),
      out.z + rng.float(-0.9, 0.9),
    ).normalize();
    const blen = len * rng.float(0.22, 0.4);
    const bend = base.clone().addScaledVector(bdir, blen);
    const br = r * 0.3;
    b.tube(
      [base, base.clone().addScaledVector(bdir, blen * 0.5), bend],
      [br, br * 0.6, br * 0.2],
      3,
      bark,
    );
    for (let t = 0; t < opts.twigs; t++) {
      const tb = base.clone().lerp(bend, rng.float(0.5, 1));
      const tdir = bdir
        .clone()
        .add(new Vector3(rng.float(-0.8, 0.8), rng.float(-0.1, 0.6), rng.float(-0.8, 0.8)))
        .normalize();
      const te = tb.clone().addScaledVector(tdir, blen * rng.float(0.35, 0.6));
      b.tube([tb, te], [br * 0.35, br * 0.1], 3, twigBark);
      if (opts.leaves && rng.next() < opts.leaves.chance)
        deadLeaves(b, te, blen * 0.07, opts.leaves.color, rng);
    }
    // The fine, leafless twig spray at the branch's end.
    twigSpray(b, bend.clone().lerp(base, 0.35), bdir, blen * 0.8, twigBark, rng, opts.sides > 3);
  }
  // And at the limb's tip, where a crown's outline is made of twigs.
  twigSpray(b, path[path.length - 2]!, dir, len * 0.4, twigBark, rng, opts.sides > 3);
}

/**
 * A bare twig spray: two crossed alpha-tested cards (one at the mid level) continuing a branch,
 * so late-autumn crowns get a fine, twiggy outline instead of stopping at blunt tubes.
 */
function twigSpray(
  b: MeshBuilder,
  from: Vector3,
  dir: Vector3,
  len: number,
  color: Color,
  rng: Rng,
  crossed: boolean,
): void {
  const d = dir
    .clone()
    .add(new Vector3(rng.float(-0.25, 0.25), rng.float(0, 0.35), rng.float(-0.25, 0.25)))
    .normalize();
  const tip = from.clone().addScaledVector(d, len);
  const side = new Vector3(-d.z, 0, d.x);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize();
  const other = new Vector3().crossVectors(side, d).normalize();
  const roll = rng.float(0, Math.PI);
  const a1 = side.clone().multiplyScalar(Math.cos(roll)).addScaledVector(other, Math.sin(roll));
  b.card(CARD.TWIGS, from, tip, a1, len * 0.5, color);
  if (crossed) {
    const a2 = side
      .clone()
      .multiplyScalar(Math.cos(roll + Math.PI / 2))
      .addScaledVector(other, Math.sin(roll + Math.PI / 2));
    b.card(CARD.TWIGS, from, tip, a2, len * 0.5, shade(color, -0.4));
  }
}

/** A few dead leaves still clinging to a twig end, hanging from their stems. */
function deadLeaves(b: MeshBuilder, at: Vector3, size: number, color: Color, rng: Rng): void {
  const count = 1 + rng.int(0, 1);
  for (let i = 0; i < count; i++) {
    const c = shade(color, rng.float(-1, 1));
    const o = at
      .clone()
      .add(
        new Vector3(rng.float(-1, 1), rng.float(-0.6, 0.2), rng.float(-1, 1)).multiplyScalar(
          size * 0.6,
        ),
      );
    const hang = new Vector3(rng.float(-0.5, 0.5), -1, rng.float(-0.5, 0.5))
      .normalize()
      .multiplyScalar(size * 1.4);
    const across = new Vector3(
      rng.float(-1, 1),
      rng.float(-0.3, 0.3),
      rng.float(-1, 1),
    ).normalize();
    // Curled: the middle of the leaf bows out.
    const curl = new Vector3()
      .crossVectors(across, hang)
      .normalize()
      .multiplyScalar(size * 0.15);
    b.card(CARD.LEAF, o, o.clone().add(hang), across, size * 1.2, c, curl);
  }
}

/**
 * A needle spray (a branchlet seen as two crossed alpha-tested cards) from `from` to `tip`,
 * arched up in the middle so tiers read as soft, layered boughs rather than solid cones.
 */
function spray(
  b: MeshBuilder,
  from: Vector3,
  tip: Vector3,
  width: number,
  color: Color,
  rng: Rng,
  crossed: boolean,
): void {
  const dir = new Vector3().subVectors(tip, from);
  const len = dir.length();
  dir.normalize();
  const side = new Vector3(-dir.z, 0, dir.x);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize();
  const normal = new Vector3().crossVectors(side, dir).normalize();
  if (normal.y < 0) normal.negate();
  const arch = normal.clone().multiplyScalar(len * 0.1);
  const roll = rng.float(-0.3, 0.3);
  const flat = side.clone().multiplyScalar(Math.cos(roll)).addScaledVector(normal, Math.sin(roll));
  b.card(CARD.NEEDLES, from, tip, flat, width, color, arch);
  if (crossed) {
    const r2 = roll + 1.2;
    const steep = side.clone().multiplyScalar(Math.cos(r2)).addScaledVector(normal, Math.sin(r2));
    b.card(CARD.NEEDLES, from, tip, steep, width * 0.75, shade(color, -0.5), arch);
  }
}

function hardwood(b: MeshBuilder, s: Species, lod: TreeLod, rng: Rng): void {
  const { form, base, width, limbs } = s.crown;
  const bark = new Color(s.colors.bark);
  const r0 = baseRadius(s);
  // The leader runs on up through the crown.
  const leaderTop = form === 'SPREADING' ? 0.78 : form === 'UPRIGHT' ? 0.97 : 0.88;
  const path = trunk(b, s, leaderTop, r0 * 0.18, lod === 0 ? 12 : 6, rng);
  const opts: LimbOpts =
    lod === 0
      ? {
          sides: 6,
          branches: form === 'UPRIGHT' ? 2 : 3,
          twigs: 2,
          leaves: s.colors.leaves
            ? { color: new Color(s.colors.leaves), chance: Math.min(1, s.leafRetention * 1.1) }
            : null,
        }
      : { sides: 3, branches: 1, twigs: 0, leaves: null };
  const ends: Vector3[] = s.perches.map((p) => new Vector3(p.at[0], p.at[1], p.at[2]));
  // Fill out the crown with more limbs, spaced around the trunk.
  const extra = Math.max(0, limbs - ends.length);
  const turn = rng.float(0, Math.PI * 2);
  const band: Record<string, [number, number, number]> = {
    // [lowest end, highest end, reach as a fraction of width]
    SPREADING: [base + 0.12, 0.72, 1],
    VASE: [0.7, 0.98, 0.75],
    ROUND: [0.5, 0.95, 0.85],
    UPRIGHT: [0.66, 0.98, 0.7],
  };
  const [lo, hi, reach] = band[form] ?? [0.6, 0.95, 0.8];
  for (let i = 0; i < extra; i++) {
    const th = turn + (i / extra) * Math.PI * 2 + rng.float(-0.4, 0.4);
    const d = width * reach * rng.float(0.65, 1);
    ends.push(new Vector3(Math.cos(th) * d, rng.float(lo, hi), Math.sin(th) * d));
  }
  for (const end of ends) {
    const reachXZ = Math.hypot(end.x, end.z);
    // Limbs leave the trunk below where they end: lower for wide, flat limbs.
    const y0 = Math.max(base, end.y - (form === 'SPREADING' ? 0.12 : 0.28) - reachXZ * 0.35);
    const from = onTrunk(path, Math.min(y0, leaderTop - 0.05));
    limb(b, from, end, r0 * (form === 'UPRIGHT' ? 0.35 : 0.45), bark, opts, rng);
  }
}

function conifer(b: MeshBuilder, s: Species, lod: TreeLod, rng: Rng): void {
  const { form, base, width, limbs } = s.crown;
  const foliage = new Color(s.colors.foliage ?? '#141d1b');
  const bark = new Color(s.colors.bark);
  const r0 = baseRadius(s);
  const crossed = lod === 0;
  if (form === 'TUFTED') {
    // Old white pine: a long bare trunk, then ragged, layered boughs, swept one way.
    const path = trunk(b, s, 1, r0 * 0.12, lod === 0 ? 12 : 6, rng);
    const sweep = rng.float(0, Math.PI * 2);
    const tufts = lod === 0 ? limbs + 4 : Math.max(4, limbs);
    const spots: Vector3[] = s.perches.map((p) => new Vector3(p.at[0], p.at[1], p.at[2]));
    for (let i = spots.length; i < tufts; i++) {
      const t = i / tufts;
      const th = sweep + rng.float(-1.3, 1.3);
      const d = width * rng.float(0.35, 0.95) * (1 - t * 0.45);
      spots.push(
        new Vector3(Math.cos(th) * d, base + (1 - base) * rng.float(0.05, 1), Math.sin(th) * d),
      );
    }
    for (const p of spots) {
      const from = onTrunk(path, Math.max(base, p.y - 0.05));
      // A limb that sags, then lifts towards its end, with needles clumped along its outer
      // two thirds: a heavy layered bough, not a bare pole with a tuft on the end.
      const run = new Vector3().subVectors(p, from);
      const len = run.length();
      const limbPath: Vector3[] = [];
      if (len > 0.03) {
        const side = new Vector3(-run.z, 0, run.x).normalize();
        const wander = len * rng.float(-0.12, 0.12);
        for (let i = 0; i <= 4; i++) {
          const t = i / 4;
          limbPath.push(
            from
              .clone()
              .addScaledVector(run, t)
              .addScaledVector(UP, -Math.sin(t * Math.PI) * len * 0.1 + t * t * len * 0.04)
              .addScaledVector(side, Math.sin(t * Math.PI) * wander),
          );
        }
        b.tube(
          limbPath,
          limbPath.map((_, i) => r0 * (0.22 - i * 0.035)),
          lod === 0 ? 5 : 3,
          bark,
        );
      } else {
        limbPath.push(p);
      }
      const clumps = len > 0.03 ? (lod === 0 ? 4 : 2) : 1;
      for (let c = 0; c < clumps; c++) {
        const t = clumps === 1 ? 1 : 0.35 + (0.65 * (c + 1)) / clumps;
        const at = t * (limbPath.length - 1);
        const seg = Math.min(limbPath.length - 2, Math.floor(at));
        const q =
          limbPath.length > 1
            ? (limbPath[seg] as Vector3).clone().lerp(limbPath[seg + 1] as Vector3, at - seg)
            : p.clone();
        // A flat, ragged clump: sprays fanning out level and a little up, largest at the end.
        const size = width * rng.float(0.26, 0.36) * (0.7 + 0.3 * t);
        const n = lod === 0 ? 7 : 3;
        const turn = rng.float(0, Math.PI * 2);
        for (let k = 0; k < n; k++) {
          const th = turn + (k / n) * Math.PI * 2 + rng.float(-0.3, 0.3);
          const l = size * rng.float(0.75, 1.1);
          const tip = q
            .clone()
            .add(new Vector3(Math.cos(th) * l, l * rng.float(0.0, 0.25), Math.sin(th) * l));
          spray(b, q, tip, l * 0.9, shade(foliage, rng.float(-1, 1)), rng, crossed);
        }
      }
    }
    return;
  }
  const path = trunk(b, s, 1, r0 * 0.1, lod === 0 ? 10 : 6, rng);
  // Perches below the tip are dead branches sticking out of the needles.
  for (const p of s.perches) {
    const end = new Vector3(p.at[0], p.at[1], p.at[2]);
    if (Math.hypot(end.x, end.z) < 0.02) continue;
    const from = onTrunk(path, end.y - 0.02);
    const tip = end.clone().add(new Vector3().subVectors(end, from).multiplyScalar(0.25));
    b.tube([from, end, tip], [r0 * 0.2, r0 * 0.12, r0 * 0.04], 4, shade(bark, 0.6));
  }
  // Whorls of boughs from the crown base to the tip. Tiered firs leave gaps between whorls,
  // spires pack them densely, hemlock boughs droop hard.
  const tiers =
    lod === 0 ? Math.round(limbs * (form === 'TIERED' ? 1.1 : 1.5)) : Math.max(4, limbs - 2);
  const span = 1 - base;
  const droop = form === 'DROOPING' ? 0.5 : form === 'TIERED' ? 0.22 : 0.14;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const y = base + span * t;
    const taper = form === 'DROOPING' ? Math.pow(1 - t, 0.85) : 1 - t;
    const r =
      width * taper * (form === 'TIERED' ? rng.float(0.85, 1) : rng.float(0.92, 1.05)) + 0.02;
    const count = Math.max(4, Math.round((lod === 0 ? 11 : 6) * (0.4 + (0.6 * r) / width)));
    const turn = rng.float(0, Math.PI * 2);
    const from = onTrunk(path, y);
    for (let k = 0; k < count; k++) {
      const th = turn + (k / count) * Math.PI * 2 + rng.float(-0.25, 0.25);
      const reach = r * rng.float(0.85, 1.1);
      const tip = from
        .clone()
        .add(new Vector3(Math.cos(th) * reach, -reach * droop, Math.sin(th) * reach));
      spray(b, from, tip, reach * 0.8, shade(foliage, rng.float(-0.9, 0.9)), rng, crossed);
    }
    // A shorter inner layer fills the crown so it stays dark and dense under fog.
    if (lod === 0) {
      for (let k = 0; k < Math.ceil(count / 2); k++) {
        const th = turn + ((k + 0.5) / Math.ceil(count / 2)) * Math.PI * 2;
        const reach = r * 0.55;
        const lift = (span / tiers) * 0.5;
        const tip = from
          .clone()
          .add(new Vector3(Math.cos(th) * reach, lift - reach * droop, Math.sin(th) * reach));
        spray(
          b,
          from.clone().setY(from.y + lift),
          tip,
          reach * 0.9,
          shade(foliage, -1),
          rng,
          false,
        );
      }
    }
  }
  // The leader: a pointed tip of upward sprays (the hemlock's nods over to one side).
  const top = onTrunk(path, 1 - span / tiers);
  const nod = form === 'DROOPING' ? 0.07 : 0;
  const lead = new Vector3(nod, 1.03, nod * 0.3);
  for (let k = 0; k < 3; k++) {
    const th = (k / 3) * Math.PI * 2;
    const tip = lead.clone().add(new Vector3(Math.cos(th) * 0.01, 0, Math.sin(th) * 0.01));
    spray(b, top, tip, width * 0.14, foliage, rng, false);
  }
}

function snag(b: MeshBuilder, s: Species, lod: TreeLod, rng: Rng): void {
  const bark = new Color(s.colors.bark);
  const r0 = baseRadius(s);
  // Snapped off: the top keeps much of its girth, with splinters.
  const path = trunk(b, s, 1, r0 * 0.45, lod === 0 ? 10 : 6, rng);
  const top = path[path.length - 1] as Vector3;
  if (lod === 0) {
    for (let i = 0; i < 4; i++) {
      const th = (i / 4) * Math.PI * 2 + rng.float(-0.4, 0.4);
      const o = new Vector3(Math.cos(th), 0, Math.sin(th)).multiplyScalar(r0 * 0.35);
      const base = top.clone().add(o);
      b.tube(
        [base, base.clone().add(new Vector3(o.x * 0.4, rng.float(0.02, 0.07), o.z * 0.4))],
        [r0 * 0.16, 0.001],
        4,
        shade(bark, 0.8),
      );
    }
  }
  const stubs: Vector3[] = s.perches
    .filter((p) => Math.hypot(p.at[0], p.at[2]) > 0.02)
    .map((p) => new Vector3(p.at[0], p.at[1], p.at[2]));
  for (let i = stubs.length; i < s.crown.limbs; i++) {
    const th = rng.float(0, Math.PI * 2);
    const d = s.crown.width * rng.float(0.4, 0.9);
    stubs.push(new Vector3(Math.cos(th) * d, rng.float(s.crown.base, 0.9), Math.sin(th) * d));
  }
  for (const end of stubs) {
    const from = onTrunk(path, end.y - 0.08);
    const dir = new Vector3().subVectors(end, from);
    const tip = end.clone().addScaledVector(dir, 0.15);
    b.tube(
      [from, end, tip],
      [r0 * 0.28, r0 * 0.15, r0 * 0.05],
      lod === 0 ? 4 : 3,
      shade(bark, -0.3),
    );
  }
}

/** Build a species' model at a detail level (one unit tall, trunk base at the origin). */
export function buildTreeGeometry(s: Species, lod: TreeLod): BufferGeometry {
  const b = new MeshBuilder();
  const rng = createRng(`tree-model/${s.id}`);
  if (s.kind === 'CONIFER') conifer(b, s, lod, rng);
  else if (s.kind === 'HARDWOOD') hardwood(b, s, lod, rng);
  else snag(b, s, lod, rng);
  return b.build();
}
