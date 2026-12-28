/**
 * How deep one drawn body is in another (#378): every vertex of its skin and clothes against the
 * other's, as posed on this frame. For tests that ask whether two bodies touch.
 */
import { type Object3D, type SkinnedMesh, Vector3 } from 'three';

export type Part = 'hand' | 'forearm' | 'body';

interface Skin {
  readonly points: Float64Array;
  readonly triangles: Uint32Array;
  readonly parts: readonly Part[];
  /** The bone each point goes with most. */
  readonly bones: readonly string[];
}

const partOf = (bone: string): Part =>
  /hand|thumb|index|middle|ring|pinky|finger/i.test(bone)
    ? 'hand'
    : /lowerarm|forearm/i.test(bone)
      ? 'forearm'
      : 'body';

function skinOf(body: Object3D): Skin {
  const points: number[] = [];
  const triangles: number[] = [];
  const parts: Part[] = [];
  const bones: string[] = [];
  const p = new Vector3();
  body.updateWorldMatrix(true, true);
  body.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible) return;
    const from = points.length / 3;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    for (let i = 0; i < position!.count; i++) {
      mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
      points.push(p.x, p.y, p.z);
      let most = 0;
      for (let c = 1; c < 4; c++)
        if (skinWeight!.getComponent(i, c) > skinWeight!.getComponent(i, most)) most = c;
      const bone = mesh.skeleton.bones[skinIndex!.getComponent(i, most)]!.name;
      bones.push(bone);
      parts.push(partOf(bone));
    }
    const index = mesh.geometry.index!;
    for (let i = 0; i < index.count; i++) triangles.push(from + index.getX(i));
  });
  return {
    points: Float64Array.from(points),
    triangles: Uint32Array.from(triangles),
    parts,
    bones,
  };
}

/** Whether a point is inside a skin: how much of the view from there it fills, front to back. */
function inside({ points: P, triangles: T }: Skin, x: number, y: number, z: number): boolean {
  let turns = 0;
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [T[t]! * 3, T[t + 1]! * 3, T[t + 2]! * 3];
    const [ax, ay, az] = [P[a]! - x, P[a + 1]! - y, P[a + 2]! - z];
    const [bx, by, bz] = [P[b]! - x, P[b + 1]! - y, P[b + 2]! - z];
    const [cx, cy, cz] = [P[c]! - x, P[c + 1]! - y, P[c + 2]! - z];
    const la = Math.hypot(ax, ay, az);
    const lb = Math.hypot(bx, by, bz);
    const lc = Math.hypot(cx, cy, cz);
    const det = ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    turns += Math.atan2(
      det,
      la * lb * lc +
        (ax * bx + ay * by + az * bz) * lc +
        (bx * cx + by * cy + bz * cz) * la +
        (cx * ax + cy * ay + cz * az) * lb,
    );
  }
  return turns / (2 * Math.PI) > 0.5;
}

const normal = new Vector3();
const [va, vb, vc, ab, ac, ap] = Array.from({ length: 6 }, () => new Vector3()) as [
  Vector3,
  Vector3,
  Vector3,
  Vector3,
  Vector3,
  Vector3,
];

/** Distance from `p` to a triangle's nearest point (Ericson, Real-Time Collision Detection). */
function toTriangle(p: Vector3): number {
  ab.subVectors(vb, va);
  ac.subVectors(vc, va);
  ap.subVectors(p, va);
  const [d1, d2] = [ab.dot(ap), ac.dot(ap)];
  if (d1 <= 0 && d2 <= 0) return ap.length();
  const bp = p.clone().sub(vb);
  const [d3, d4] = [ab.dot(bp), ac.dot(bp)];
  if (d3 >= 0 && d4 <= d3) return bp.length();
  const cp = p.clone().sub(vc);
  const [d5, d6] = [ab.dot(cp), ac.dot(cp)];
  if (d6 >= 0 && d5 <= d6) return cp.length();
  const wc = d1 * d4 - d3 * d2;
  if (wc <= 0 && d1 >= 0 && d3 <= 0) return ap.addScaledVector(ab, -d1 / (d1 - d3)).length();
  const wb = d5 * d2 - d1 * d6;
  if (wb <= 0 && d2 >= 0 && d6 <= 0) return ap.addScaledVector(ac, -d2 / (d2 - d6)).length();
  const wa = d3 * d6 - d5 * d4;
  if (wa <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0)
    return bp.addScaledVector(vc.sub(vb), -(d4 - d3) / (d4 - d3 + d5 - d6)).length();
  const n = 1 / (wa + wb + wc);
  return ap
    .addScaledVector(ab, -wb * n)
    .addScaledVector(ac, -wc * n)
    .length();
}

/** How far a point (world) is from the nearest triangle of a body as posed now (m), inside or out. */
export function fromSkin(at: Vector3, body: Object3D): number {
  const { points: P, triangles: T } = skinOf(body);
  let least = Infinity;
  for (let t = 0; t < T.length; t += 3) {
    va.fromArray(P, T[t]! * 3);
    vb.fromArray(P, T[t + 1]! * 3);
    vc.fromArray(P, T[t + 2]! * 3);
    least = Math.min(least, toTriangle(at));
  }
  return least;
}

/**
 * How far the deepest point of each part of `one` is in `other` (m, 0 where none is), and the least
 * gap between `one`'s hands and `other` (m, up to `NEAR`). Only `parts` are looked at: a whole body
 * takes many times as long as its arms.
 */
export function skinDepth(
  one: Object3D,
  other: Object3D,
  parts: readonly Part[] = ['hand', 'forearm', 'body'],
) {
  const NEAR = 0.12;
  const mine = skinOf(one);
  const theirs = skinOf(other);
  const deep: Record<Part, number> = { hand: 0, forearm: 0, body: 0 };
  /** What the deepest point of each part met: its bone, and theirs. */
  const met: Record<Part, string> = { hand: '', forearm: '', body: '' };
  let gap = NEAR;
  // Their triangles by where they are, in cells of `NEAR`.
  const cells = new Map<string, number[]>();
  const cell = (v: number) => Math.floor(v / NEAR);
  const { points: P, triangles: T } = theirs;
  for (let t = 0; t < T.length; t += 3) {
    const at = [T[t]! * 3, T[t + 1]! * 3, T[t + 2]! * 3];
    const [lo, hi] = [Math.min, Math.max].map((f) =>
      [0, 1, 2].map((k) => cell(f(...at.map((i) => P[i + k]!)))),
    ) as [number[], number[]];
    for (let x = lo[0]! - 1; x <= hi[0]! + 1; x++)
      for (let y = lo[1]! - 1; y <= hi[1]! + 1; y++)
        for (let z = lo[2]! - 1; z <= hi[2]! + 1; z++) {
          const key = `${x},${y},${z}`;
          const list = cells.get(key);
          if (list) list.push(t);
          else cells.set(key, [t]);
        }
  }
  const p = new Vector3();
  for (let i = 0; i < mine.parts.length; i++) {
    if (!parts.includes(mine.parts[i]!)) continue;
    p.fromArray(mine.points, i * 3);
    const near = cells.get(`${cell(p.x)},${cell(p.y)},${cell(p.z)}`);
    if (!near) continue;
    let d = NEAR;
    let at = 0;
    let side = 0;
    for (const t of near) {
      va.fromArray(P, T[t]! * 3);
      vb.fromArray(P, T[t + 1]! * 3);
      vc.fromArray(P, T[t + 2]! * 3);
      const to = toTriangle(p);
      if (to >= d) continue;
      d = to;
      at = T[t]!;
      // How squarely in front of that triangle it is: well in front, it is outside.
      va.fromArray(P, T[t]! * 3);
      normal.crossVectors(ab, ac).normalize();
      side = normal.dot(ap.subVectors(p, va)) / Math.max(1e-6, to);
    }
    const part = mine.parts[i]!;
    // (Deeper than `NEAR` from every side is only a thick chest: its rim is counted.)
    if (d > deep[part] && d < NEAR && side < 0.5 && inside(theirs, p.x, p.y, p.z)) {
      deep[part] = d;
      met[part] = `${mine.bones[i]} in ${theirs.bones[at]}`;
    }
    if (part === 'hand') gap = Math.min(gap, d);
  }
  return { ...deep, gap, met };
}
