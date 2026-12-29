/**
 * One who claws at somebody never swings its back to them (#372). The wide blow is a captured one, and
 * its follow-through carries the shoulders 160° round: the attacker stood there with its back to whom
 * it had just struck. From a little past the blow's landing on, the turn runs out softly instead: the
 * back untwists over the hips, which go round as they did.
 *
 * On the skeleton, over the pose. By the pose alone (no state), so it comes and goes as the swing does.
 * Allocates nothing per frame.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import { setWorldRotation } from './ik';

/** The shoulders turn freely as far as this from the way it faces (rad), and in all no further than this more. */
const FREE = (85 * Math.PI) / 180;
const MORE = (22 * Math.PI) / 180;
/** A turn past this the other way round is one that has gone past the back (rad). */
const ROUND = (110 * Math.PI) / 180;

const UP = new Vector3(0, 1, 0);
const left = new Vector3();
const right = new Vector3();
const ahead = new Vector3();
const turn = new Quaternion();
const q = new Quaternion();

/** How much of a turn of `angle` (rad) is left. */
export function capped(angle: number): number {
  const a = Math.abs(angle);
  if (a <= FREE) return angle;
  return Math.sign(angle) * (FREE + MORE * (1 - Math.exp(-(a - FREE) / MORE)));
}

export class TurnCap {
  private readonly root: Object3D;
  private readonly arms: readonly [left: Object3D, right: Object3D];
  /** Its back, from the hips up to where the shoulders branch off. */
  private readonly back: Object3D[] = [];

  constructor(root: Object3D, hips: Object3D, arms: readonly [left: Object3D, right: Object3D]) {
    this.root = root;
    this.arms = arms;
    const both = new Set<Object3D>();
    for (let b = arms[0].parent; b && b !== hips; b = b.parent) both.add(b);
    for (let b = arms[1].parent; b && b !== hips; b = b.parent)
      if (both.has(b)) this.back.unshift(b);
  }

  /** How far the shoulders are turned from the way it faces (rad; the wide blow takes them below 0). */
  turned(): number {
    this.arms[0].getWorldPosition(left);
    this.arms[1].getWorldPosition(right);
    left.sub(right);
    // (A character looks down its own -z.)
    this.root.getWorldDirection(ahead).negate();
    // (Ahead of the shoulders: square to the line from right to left.)
    const x = -left.z;
    const z = left.x;
    let angle = Math.atan2(z * ahead.x - x * ahead.z, x * ahead.x + z * ahead.z);
    if (angle > ROUND) angle -= 2 * Math.PI;
    return angle;
  }

  update(): void {
    const { back } = this;
    if (back.length === 0) return;
    const angle = this.turned();
    const over = angle - capped(angle);
    if (over === 0) return;
    turn.setFromAxisAngle(UP, over / back.length);
    for (let i = 0; i < back.length; i++) {
      const bone = back[i]!;
      bone.getWorldQuaternion(q).premultiply(turn);
      setWorldRotation(bone, q);
      bone.updateMatrixWorld(true);
    }
  }
}
