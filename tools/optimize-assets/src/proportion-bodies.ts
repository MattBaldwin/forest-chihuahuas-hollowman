/**
 * Re-proportion the composed player bodies to adult human ratios (issue #257, ADR 0059).
 *
 * The Quaternius bodies are stylized: long legs, a short torso, narrow shoulders and an upper arm
 * shorter than the forearm. Scaling bones at load can only stretch whatever is skinned to them, so
 * the body is reshaped here instead, once, in its bind pose (a T-pose): one smooth warp of space
 * moves every vertex AND every joint. Because skin and skeleton go through the same function:
 *
 * - a joint stays where it was inside its limb, so nothing pinches or shears when it bends;
 * - layered garments (shirt over trousers over skin) stay in the same order, with no new gaps;
 * - joint rotations do not change, so the shared clips retarget as before.
 *
 * The warp is built from landmarks (`BodyShape`), all in metres at the client's rig scale, each a
 * [before, after] pair, joined by monotone cubics.
 */
import type { Document, Node } from '@gltf-transform/core';
import { HEAD_BONE, HEAD_MOUNT, invertAffine, type Vec3 } from './player-bodies';

/** A landmark: where it is on the composed body, and where it goes (metres). */
export type Landmark = readonly [from: number, to: number];

export interface BodyShape {
  /** Metres per world unit of the composed model (the client's rig scale). */
  scale: number;
  /** Heights from the ground up, soles to the head joint. Above the last, the head only moves. */
  heights: readonly Landmark[];
  /** Half-widths along the T-posed arm: neck, shoulder joint, elbow, wrist. */
  arm: readonly Landmark[];
  /** The hand's uniform scale about the wrist. */
  hand: number;
  /** Arm thickness along the arm: [half-width before, scale]. */
  armGirth: readonly Landmark[];
  /** Height of the T-posed arm's axis, before. */
  armHeight: number;
  /** Below the shoulder yoke: [height before, width scale] (hips, waist, chest). */
  width: readonly Landmark[];
  /** [height before, depth scale] about the body's axis `depthAxis` (z). */
  depth: readonly Landmark[];
  depthAxis: number;
  /** Heights (before) between which the width profile hands over to the shoulder yoke. */
  yoke: Landmark;
  /** Heights (before) between which widths return to the head's own: the neck, under the jaw. */
  head: Landmark;
  /** How far the shoulders (and the arms with them) slope down from the neck (metres). */
  slope: number;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * A monotone cubic (Fritsch–Carlson) through `points`, straight beyond the ends (slopes `start`
 * and `end`, by default those of the end segments). Monotone, so the warp never folds a surface.
 */
export function monotone(
  points: readonly Landmark[],
  start?: number,
  end?: number,
): (x: number) => number {
  const n = points.length;
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(points[i + 1]![0] - points[i]![0]);
    d.push((points[i + 1]![1] - points[i]![1]) / h[i]!);
  }
  const m: number[] = [start ?? d[0]!];
  for (let i = 1; i < n - 1; i++) {
    const [a, b] = [d[i - 1]!, d[i]!];
    const [w1, w2] = [2 * h[i]! + h[i - 1]!, h[i]! + 2 * h[i - 1]!];
    m.push(a * b <= 0 ? 0 : (w1 + w2) / (w1 / a + w2 / b));
  }
  m.push(end ?? d[n - 2]!);
  return (x) => {
    if (x <= points[0]![0]) return points[0]![1] + m[0]! * (x - points[0]![0]);
    if (x >= points[n - 1]![0]) return points[n - 1]![1] + m[n - 1]! * (x - points[n - 1]![0]);
    let i = 0;
    while (x > points[i + 1]![0]) i++;
    const t = (x - points[i]![0]) / h[i]!;
    const [t2, t3] = [t * t, t * t * t];
    return (
      (2 * t3 - 3 * t2 + 1) * points[i]![1] +
      (t3 - 2 * t2 + t) * h[i]! * m[i]! +
      (3 * t2 - 2 * t3) * points[i + 1]![1] +
      (t3 - t2) * h[i]! * m[i + 1]!
    );
  };
}

/** How far below its axis the T-posed arm reaches: whole arm to there, none of it past there. */
const ARM_BAND: Landmark = [0.09, 0.17];

/** The warp for a body: a point in metres (x across, y up, z forward) to its new place. */
export function bodyWarp(s: BodyShape): (p: Vec3) => Vec3 {
  const height = monotone(s.heights, 1, 1);
  const [, shoulder, , wrist] = s.arm as [Landmark, Landmark, Landmark, Landmark];
  const across = monotone([[0, 0], ...s.arm], undefined, s.hand);
  const flat = (points: readonly Landmark[]) => {
    const f = monotone(points, 0, 0);
    return (x: number) => f(x);
  };
  const width = flat(s.width);
  const depth = flat(s.depth);
  const girth = flat([...s.armGirth, [wrist[0] + 0.03, s.hand]]);
  const armTo = height(s.armHeight);
  return ([x, y, z]) => {
    const side = Math.abs(x);
    // 0 on the trunk, the legs and the head; 1 out on the arm (past the shoulder, at arm height).
    const head = smooth(s.head[0], s.head[1], y);
    const level = 1 - smooth(ARM_BAND[0], ARM_BAND[1], s.armHeight - y);
    const out = smooth(shoulder[0] - 0.01, shoulder[0] + 0.11, side) * level * (1 - head);
    const yoke = Math.max(out, smooth(s.yoke[0], s.yoke[1], y));
    const g = girth(side);
    const x2 = mix(mix(side * width(y), across(side), yoke), side, head);
    const y2 = mix(height(y), armTo + (y - s.armHeight) * g, out);
    const drop =
      s.slope * smooth(s.arm[0]![0], shoulder[0], side) * Math.max(out, yoke) * (1 - head);
    const dz = z - s.depthAxis;
    const z2 = s.depthAxis + dz * mix(depth(y), g, out);
    return [Math.sign(x) * x2, y2 - drop, z2];
  };
}

type M4 = number[];

const mul = (a: ArrayLike<number>, b: ArrayLike<number>): M4 => {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) out[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return out;
};
const apply = (m: ArrayLike<number>, [x, y, z]: Vec3): Vec3 => [
  m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
  m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
  m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
];

const skinnedNodes = (doc: Document): Node[] =>
  doc
    .getRoot()
    .listNodes()
    .filter((n) => n.getMesh() && n.getSkin());

/** Reshape a composed body in place: its skinned meshes, joints and inverse bind matrices. */
export function proportionBody(doc: Document, shape: BodyShape): void {
  const metres = bodyWarp(shape);
  const k = shape.scale;
  const warp = (p: Vec3): Vec3 => {
    const q = metres([p[0] * k, p[1] * k, p[2] * k]);
    return [q[0] / k, q[1] / k, q[2] / k];
  };
  const nodes = skinnedNodes(doc);
  const joints = new Set(nodes.flatMap((n) => n.getSkin()!.listJoints()));
  const before = new Map([...joints].map((j) => [j, j.getWorldMatrix() as M4]));

  // Mesh space → world in the bind pose, per mesh node: the same for every joint of a skin.
  const binds = new Map<Node, M4>();
  for (const node of nodes) {
    const skin = node.getSkin()!;
    const ibm = skin.getInverseBindMatrices()!;
    let bind: M4 | null = null;
    skin.listJoints().forEach((j, i) => {
      const m = mul(before.get(j)!, ibm.getElement(i, []));
      if (!bind) bind = m;
      else if (m.some((v, e) => Math.abs(v - bind![e]!) > (e < 12 ? 1e-2 * 100 : 1e-3)))
        throw new Error(`${node.getName()}: joint ${j.getName()} is not at rest in its bind pose`);
    });
    binds.set(node, bind!);
  }

  // Vertices. Accessors may be shared between primitives: move each once.
  const moved = new Set<unknown>();
  for (const node of nodes) {
    const bind = binds.get(node)!;
    const inverse = invertAffine(bind);
    for (const prim of node.getMesh()!.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')!;
      const nor = prim.getAttribute('NORMAL')!;
      if (moved.has(pos)) continue;
      moved.add(pos);
      const el: number[] = [];
      for (let v = 0; v < pos.getCount(); v++) {
        const p = apply(bind, pos.getElement(v, el).slice(0, 3) as Vec3);
        const q = warp(p);
        pos.setElement(v, apply(inverse, q));
        // The normal, from two tangents carried through the warp.
        const n = nor.getElement(v, el).slice(0, 3) as Vec3;
        const o = apply(bind, [0, 0, 0]);
        const w = apply(bind, n).map((c, a) => c - o[a]!) as Vec3;
        const t1 = cross(w, Math.abs(w[0]) < 0.9 * Math.hypot(...w) ? [1, 0, 0] : [0, 1, 0]);
        const t2 = cross(w, t1);
        const carry = (t: Vec3): Vec3 => {
          const e = 5e-4 / Math.hypot(...t);
          const a = warp([p[0] + t[0] * e, p[1] + t[1] * e, p[2] + t[2] * e]);
          const b = warp([p[0] - t[0] * e, p[1] - t[1] * e, p[2] - t[2] * e]);
          return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
        };
        const n2 = cross(carry(t1), carry(t2));
        const to = invertDirection(inverse, n2);
        // Two tangents of a right-handed frame: keep the side the normal was on.
        const sign = to[0] * n[0] + to[1] * n[1] + to[2] * n[2] < 0 ? -1 : 1;
        nor.setElement(v, to.map((c) => c * sign) as Vec3);
      }
    }
  }

  // Joints: each to its warped place, turned as before. Parents first.
  const place = (j: Node): Vec3 => {
    const m = before.get(j)!;
    return warp([m[12]!, m[13]!, m[14]!]);
  };
  const depthOf = (n: Node): number => {
    const p = n.getParentNode();
    return p ? 1 + depthOf(p) : 0;
  };
  for (const j of [...joints].sort((a, b) => depthOf(a) - depthOf(b))) {
    const parent = j.getParentNode();
    const at = place(j);
    j.setTranslation(parent ? apply(invertAffine(parent.getWorldMatrix()), at) : at);
  }
  for (const node of nodes) {
    const skin = node.getSkin()!;
    const ibm = skin.getInverseBindMatrices()!;
    skin
      .listJoints()
      .forEach((j, i) =>
        ibm.setElement(i, mul(invertAffine(j.getWorldMatrix()), binds.get(node)!)),
      );
  }
  if (
    !doc
      .getRoot()
      .listNodes()
      .some((n) => n.getName() === HEAD_MOUNT)
  )
    throw new Error(`No ${HEAD_MOUNT} on the ${HEAD_BONE} bone`);
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** A direction through a matrix's rotation and scale, normalised (uniform scale assumed). */
function invertDirection(m: ArrayLike<number>, d: Vec3): Vec3 {
  const o = apply(m, [0, 0, 0]);
  const p = apply(m, d);
  const v: Vec3 = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  const len = Math.hypot(...v) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}
