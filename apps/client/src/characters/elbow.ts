/**
 * An elbow bends one way only (#440). What brings a hand somewhere turns the upper arm the short way
 * to where its elbow goes, and says nothing of its roll: as a creature drew its claws back, the
 * forearm lay folded backwards across its own shoulder blade for five pictures. Here the upper arm
 * is rolled under it until the forearm lies on the side it bends to. Nothing moves: shoulder, elbow
 * and hand are where they were.
 *
 * On the skeleton, over all that has posed the arm. Allocates nothing per frame.
 */
import { Quaternion, Vector3 } from 'three';
import type { Arm } from './arm-stop';
import { setWorldRotation } from './ik';

/** So far off the side it bends to, a forearm may lie (rad): the shoulder gives that much. */
export const GIVES = (40 * Math.PI) / 180;
/** Bent less than the first, an arm has no side (rad); from the second on it has. */
const BENT = [0.15, 0.6] as const;

const shoulder = new Vector3();
const elbow = new Vector3();
const upper = new Vector3();
const fore = new Vector3();
const local = new Vector3();
const q = new Quaternion();
const held = new Quaternion();
const roll = new Quaternion();

/**
 * How far round its upper arm the forearm is from the side it bends to (rad; 0: right on it), seen down
 * the arm. `side`: that is the upper arm's own +x (1, the left one) or -x (-1, the right one).
 */
export function offItsHinge([top, mid, hand]: Arm, side: 1 | -1): number {
  mid.getWorldPosition(elbow);
  fore.subVectors(hand.getWorldPosition(local), elbow);
  local.copy(fore).applyQuaternion(top.getWorldQuaternion(q).invert());
  return Math.atan2(-side * local.z, side * local.x);
}

/** Rolls the upper arm of `arm` until the elbow bends the way one does. */
export function hinge(arm: Arm, side: 1 | -1): void {
  const [top, mid] = arm;
  const off = offItsHinge(arm, side);
  const over = Math.sign(off) * Math.max(0, Math.abs(off) - GIVES);
  if (over === 0) return;
  top.getWorldPosition(shoulder);
  upper.subVectors(elbow, shoulder).normalize();
  const bend = upper.angleTo(fore);
  const u = Math.min(1, Math.max(0, (bend - BENT[0]) / (BENT[1] - BENT[0])));
  const much = u * u * (3 - 2 * u);
  if (much === 0) return;
  mid.getWorldQuaternion(held);
  roll.setFromAxisAngle(upper, over * much);
  setWorldRotation(top, top.getWorldQuaternion(q).premultiply(roll));
  top.updateMatrixWorld(true);
  setWorldRotation(mid, held);
  mid.updateMatrixWorld(true);
}
