import { type Object3D, Quaternion, Vector3 } from 'three';

/**
 * Two-bone IK: the elbow (or knee) for a chain `root → elbow → wrist` of lengths `l1`, `l2`
 * reaching for `target`, bending towards `pole` (a direction). The wrist goes to `target`, or as
 * close as the chain reaches. Writes `outElbow` and `outWrist`; allocates nothing.
 */
export function solveTwoBone(
  root: Vector3,
  l1: number,
  l2: number,
  target: Vector3,
  pole: Vector3,
  outElbow: Vector3,
  outWrist: Vector3,
): void {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const dz = target.z - root.z;
  const len = Math.hypot(dx, dy, dz) || 1e-6;
  const d = Math.min(Math.max(len, Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.999);
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;
  outWrist.set(root.x + ux * d, root.y + uy * d, root.z + uz * d);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // Pole direction, made perpendicular to the root → wrist line.
  const pd = pole.x * ux + pole.y * uy + pole.z * uz;
  let px = pole.x - ux * pd;
  let py = pole.y - uy * pd;
  let pz = pole.z - uz * pd;
  let pl = Math.hypot(px, py, pz);
  if (pl < 1e-6) {
    // Pole along the line: any perpendicular will do.
    px = -uz;
    py = 0;
    pz = ux;
    pl = Math.hypot(px, py, pz) || 1;
  }
  outElbow.set(
    root.x + ux * a + (px / pl) * h,
    root.y + uy * a + (py / pl) * h,
    root.z + uz * a + (pz / pl) * h,
  );
}

const qa = new Quaternion();
const qb = new Quaternion();
const qc = new Quaternion();
const va = new Vector3();
const vb = new Vector3();

/**
 * Blend `bone`'s local rotation towards the one that gives it world rotation `world` (`w` = 1:
 * exactly). Its world matrix is not updated.
 */
export function setWorldRotation(bone: Object3D, world: Quaternion, w = 1): void {
  if (bone.parent) bone.parent.getWorldQuaternion(qc).invert();
  else qc.identity();
  qc.multiply(world);
  if (w >= 1) bone.quaternion.copy(qc);
  else bone.quaternion.slerp(qc, w);
}

/**
 * Turn `bone` so the direction from `from` to `child` (world positions) points from `from` to
 * `to`, then update its world matrix and its children's.
 */
export function aimBone(bone: Object3D, from: Vector3, child: Vector3, to: Vector3, w = 1): void {
  const cur = va.copy(child).sub(from).normalize();
  const want = vb.copy(to).sub(from).normalize();
  qa.setFromUnitVectors(cur, want);
  bone.getWorldQuaternion(qb);
  qa.multiply(qb);
  setWorldRotation(bone, qa, w);
  bone.updateMatrixWorld(true);
}
