/**
 * Repairs to the composed bodies' garments, in the bind pose (issue #260):
 *
 * - `tuckWaist`: the trousers are closed by a lid at the waist. Where it is wider than the shirt's
 *   hem it stuck out as a ledge facing the sky, and the moon drew a white line round the waist.
 *   The trouser top is brought inside the hem, all the way round.
 * - `followShirt`: what is under the shirt moves with it, so it stays under in every pose.
 * - `settleLedges`: simplifying the mesh left single small triangles that share no vertex with
 *   their surroundings and are shaded flat (one behind each knee, facing straight up: a white dash
 *   at night). They take the normals of the surface around them.
 */
import type { Document, Node, Primitive } from '@gltf-transform/core';
import type { Vec3 } from './player-bodies';

/**
 * How far inside the shirt the trouser top ends, over what height below the hem it gets there, how
 * far above the hem it reaches at least, and how far above it the shirt is measured (metres).
 */
export const WAIST_TUCK = {
  inset: 0.015,
  below: 0.004,
  blend: 0.05,
  overlap: 0.02,
  slice: 0.02,
} as const;
/** A triangle on its own is a leftover ledge up to this area (square metres). */
const LEDGE_AREA = 2e-4;
/** Neighbours a ledge takes its normals from. */
const LEDGE_NEIGHBOURS = 4;

type M4 = ArrayLike<number>;

const multiply = (a: M4, b: M4): number[] => {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) out[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return out;
};
const point = (m: M4, [x, y, z]: Vec3): Vec3 => [
  m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
  m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
  m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
];

/** A garment's vertices in metres in the bind pose (y up), and the way back into its mesh. */
export interface Garment {
  prim: Primitive;
  /** The skin's joints, by name: what the primitive's JOINTS_0 count into. */
  joints: string[];
  points: Vec3[];
  /** How far each vertex's normal faces up: 1 = the sky, -1 = the ground. */
  up: number[];
  indices: number[];
  toMesh: (p: Vec3) => Vec3;
}

export function garment(
  doc: Document,
  material: string,
  invert: (m: number[]) => number[],
): Garment {
  for (const node of doc.getRoot().listNodes()) {
    const prim = node
      .getMesh()
      ?.listPrimitives()
      .find((p) => p.getMaterial()?.getName() === material);
    if (!prim || !node.getSkin()) continue;
    const bind = bindMatrix(node);
    const back = invert(bind);
    const pos = prim.getAttribute('POSITION')!;
    const points = Array.from({ length: pos.getCount() }, (_, i) =>
      point(bind, pos.getElement(i, [] as number[]).slice(0, 3) as Vec3),
    );
    const nor = prim.getAttribute('NORMAL')!;
    const row: Vec3 = [bind[1]!, bind[5]!, bind[9]!];
    const up = points.map((_, i) => {
      const n = nor.getElement(i, []);
      return (row[0] * n[0]! + row[1] * n[1]! + row[2] * n[2]!) / Math.hypot(...row);
    });
    const indices = [...prim.getIndices()!.getArray()!];
    const joints = node
      .getSkin()!
      .listJoints()
      .map((j) => j.getName());
    return { prim, joints, points, up, indices, toMesh: (p) => point(back, p) };
  }
  throw new Error(`No skinned ${material} garment`);
}

function bindMatrix(node: Node): number[] {
  const skin = node.getSkin()!;
  return multiply(
    skin.listJoints()[0]!.getWorldMatrix(),
    skin.getInverseBindMatrices()!.getElement(0, []),
  );
}

type Slice = [Vec3, Vec3][];

/** A garment cut by a horizontal plane, as segments. */
export function sliceAt(g: Garment, y: number): Slice {
  const out: Slice = [];
  for (let t = 0; t < g.indices.length; t += 3) {
    const tri = [0, 1, 2].map((k) => g.points[g.indices[t + k]!]!);
    const cut: Vec3[] = [];
    for (let k = 0; k < 3; k++) {
      const [a, b] = [tri[k]!, tri[(k + 1) % 3]!];
      if (a[1] < y === b[1] < y) continue;
      const f = (y - a[1]) / (b[1] - a[1]);
      cut.push([a[0] + (b[0] - a[0]) * f, y, a[2] + (b[2] - a[2]) * f]);
    }
    if (cut.length === 2) out.push([cut[0]!, cut[1]!]);
  }
  return out;
}

/** A slice's outer radius in the direction (dx, dz) from the body's axis (0, axisZ); 0 if none. */
export function radiusAt(slice: Slice, axisZ: number, dx: number, dz: number): number {
  let best = 0;
  for (const [a, b] of slice) {
    const [ax, az] = [a[0], a[2] - axisZ];
    const [ex, ez] = [b[0] - a[0], b[2] - a[2]];
    const det = dx * ez - dz * ex;
    if (Math.abs(det) < 1e-12) continue;
    const r = (ax * ez - az * ex) / det;
    const t = (ax * dz - az * dx) / det;
    if (t >= -1e-6 && t <= 1 + 1e-6) best = Math.max(best, r);
  }
  return best;
}

/** The lowest point of a garment (metres). */
export const lowest = (g: Garment): number => Math.min(...g.points.map((p) => p[1]));

/** Bring the trouser top inside the shirt's hem. Returns how many vertices moved. */
export function tuckWaist(bottom: Garment, top: Garment, axisZ: number): number {
  const hem = lowest(top);
  const slice = sliceAt(top, hem + WAIST_TUCK.slice);
  if (slice.length < 3) throw new Error('The shirt does not go round the waist');
  const crown = Math.max(...bottom.points.map((p) => p[1]));
  const lift = Math.max(0, hem + WAIST_TUCK.overlap - crown);
  const start = hem - WAIST_TUCK.below - WAIST_TUCK.blend;
  const pos = bottom.prim.getAttribute('POSITION')!;
  let moved = 0;
  bottom.points.forEach((p, i) => {
    const t = Math.min(1, Math.max(0, (p[1] - start) / WAIST_TUCK.blend));
    if (t === 0) return;
    const w = t * t * (3 - 2 * t);
    const [x, z] = [p[0], p[2] - axisZ];
    const r = Math.hypot(x, z);
    const outer = r < 1e-4 ? 0 : radiusAt(slice, axisZ, x / r, z / r);
    const k = outer ? Math.min(1, (r + (outer - WAIST_TUCK.inset - r) * w) / r) : 1;
    if (k === 1 && lift === 0) return;
    const q: Vec3 = [x * k, p[1] + lift * w, z * k + axisZ];
    bottom.points[i] = q;
    pos.setElement(i, bottom.toMesh(q));
    moved++;
  });
  return moved;
}

/** The nearest point on a garment, as [vertex, share] of the triangle it lies on. */
function nearestOn(g: Garment, p: Vec3): [vertex: number, share: number][] {
  const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  let best: [number, number][] = [];
  let near = Infinity;
  const offer = (ids: number[], shares: number[]) => {
    const q: [number, number, number] = [0, 0, 0];
    ids.forEach((v, k) => g.points[v]!.forEach((c, a) => (q[a]! += c * shares[k]!)));
    const d = Math.hypot(...sub(p, q));
    if (d < near) [near, best] = [d, ids.map((v, k) => [v, shares[k]!])];
  };
  for (let t = 0; t < g.indices.length; t += 3) {
    const ids = g.indices.slice(t, t + 3);
    const [a, b, c] = ids.map((v) => g.points[v]!) as [Vec3, Vec3, Vec3];
    const [u, w, r] = [sub(b, a), sub(c, a), sub(p, a)];
    const [uu, uw, ww, ru, rw] = [dot(u, u), dot(u, w), dot(w, w), dot(r, u), dot(r, w)];
    const det = uu * ww - uw * uw;
    const [y, z] = [(ww * ru - uw * rw) / det, (uu * rw - uw * ru) / det];
    if (y >= 0 && z >= 0 && y + z <= 1) offer(ids, [1 - y - z, y, z]);
    else {
      for (let k = 0; k < 3; k++) {
        const [i, j] = [ids[k]!, ids[(k + 1) % 3]!];
        const e = sub(g.points[j]!, g.points[i]!);
        const f = Math.min(1, Math.max(0, dot(sub(p, g.points[i]!), e) / (dot(e, e) || 1)));
        offer([i, j], [1 - f, f]);
      }
    }
  }
  return best;
}

/**
 * Make the trousers above the hem move with the shirt that covers them, by giving each vertex the
 * skin weights of the nearest point on the shirt: otherwise they poke through it when the hips bend.
 */
export function followShirt(bottom: Garment, top: Garment): number {
  const from = ['JOINTS_0', 'WEIGHTS_0'].map((a) => top.prim.getAttribute(a)!);
  const to = ['JOINTS_0', 'WEIGHTS_0'].map((a) => bottom.prim.getAttribute(a)!);
  const joint = top.joints.map((name) => {
    const i = bottom.joints.indexOf(name);
    if (i < 0) throw new Error(`The trousers' skin has no joint ${name}`);
    return i;
  });
  const hem = lowest(top) - WAIST_TUCK.below;
  let moved = 0;
  bottom.points.forEach((p, i) => {
    if (p[1] < hem) return;
    const sum = new Map<number, number>();
    for (const [v, share] of nearestOn(top, p)) {
      const js = from[0]!.getElement(v, [] as number[]);
      const ws = from[1]!.getElement(v, [] as number[]);
      js.forEach((j, k) => sum.set(joint[j]!, (sum.get(joint[j]!) ?? 0) + ws[k]! * share));
    }
    // A vertex holds four joints: keep the strongest.
    const kept = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = kept.reduce((t, [, w]) => t + w, 0);
    while (kept.length < 4) kept.push([0, 0]);
    to[0]!.setElement(
      i,
      kept.map(([j]) => j),
    );
    to[1]!.setElement(
      i,
      kept.map(([, w]) => w / total),
    );
    moved++;
  });
  return moved;
}

/** Shade leftover single triangles like the surface around them. Returns how many there were. */
export function settleLedges(g: Garment): number {
  const uses = new Map<number, number>();
  for (const i of g.indices) uses.set(i, (uses.get(i) ?? 0) + 1);
  const ledges: number[][] = [];
  for (let t = 0; t < g.indices.length; t += 3) {
    const tri = g.indices.slice(t, t + 3);
    if (tri.some((i) => uses.get(i) !== 1)) continue;
    const [a, b, c] = tri.map((i) => g.points[i]!) as [Vec3, Vec3, Vec3];
    const u = b.map((v, k) => v - a[k]!) as Vec3;
    const w = c.map((v, k) => v - a[k]!) as Vec3;
    const area =
      Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) /
      2;
    if (area < LEDGE_AREA) ledges.push(tri);
  }
  const own = new Set(ledges.flat());
  const nor = g.prim.getAttribute('NORMAL')!;
  for (const i of own) {
    const near = g.points
      .map((p, j) => ({ j, d: Math.hypot(...p.map((c, k) => c - g.points[i]![k]!)) }))
      .filter(({ j }) => !own.has(j))
      .sort((a, b) => a.d - b.d)
      .slice(0, LEDGE_NEIGHBOURS);
    const n: [number, number, number] = [0, 0, 0];
    for (const { j, d } of near) {
      const m = nor.getElement(j, []);
      for (let k = 0; k < 3; k++) n[k]! += m[k]! / (d + 1e-3);
    }
    const len = Math.hypot(...n) || 1;
    nor.setElement(i, n.map((c) => c / len) as Vec3);
  }
  return ledges.length;
}
