/**
 * The hips and two legs of a drawn body, moved in the world over whatever posed them (#310): what a
 * struck body's stagger (`hit-step.ts`) and a dodge (`dodge-step.ts`) both work with. Allocates
 * nothing per frame.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import { aimBone, setWorldRotation, solveTwoBone } from './ik';

export type Leg = readonly [thigh: Object3D, shin: Object3D, foot: Object3D];

/** A leg is never stretched past this share of its length. */
const STRAIGHTEST = 0.99;

const hip = new Vector3();
const knee = new Vector3();
const ankle = new Vector3();
const ahead = new Vector3();
const pole = new Vector3();
const toes = new Vector3();
const kneeTo = new Vector3();
const ankleTo = new Vector3();
const q = new Quaternion();
const p = new Quaternion();
const sole = new Quaternion();
const UP = new Vector3(0, 1, 0);

export class LegRig {
  readonly hips: Object3D;
  readonly legs: readonly [Leg, Leg];

  constructor(hips: Object3D, legs: readonly [Leg, Leg]) {
    this.hips = hips;
    this.legs = legs;
  }

  /**
   * Move the hips by `by` (world) and turn them by `yaw`. Some skeletons hang the thighs beside
   * the hips rather than from them: those go along.
   */
  moveHips(by: Vector3, yaw: number): void {
    const { hips, legs } = this;
    hips.getWorldPosition(hip);
    p.setFromAxisAngle(UP, yaw);
    for (let i = 0; i < 2; i++) {
      const thigh = legs[i]![0];
      if (thigh.parent === hips) continue;
      thigh.getWorldPosition(knee).sub(hip).applyQuaternion(p).add(hip).add(by);
      thigh.parent?.worldToLocal(knee);
      thigh.position.copy(knee);
      thigh.updateMatrixWorld(true);
    }
    hip.add(by);
    hips.parent?.worldToLocal(hip);
    hips.position.copy(hip);
    if (yaw !== 0) {
      hips.getWorldQuaternion(q);
      setWorldRotation(hips, q.premultiply(p));
    }
    hips.updateMatrixWorld(true);
  }

  /** How far the hips may come down before the leg to `to` is folded to `share` of its length. */
  room([thigh, shin, foot]: Leg, to: Vector3, share: number): number {
    thigh.getWorldPosition(hip);
    shin.getWorldPosition(knee);
    foot.getWorldPosition(ankle);
    return hip.y - to.y - (hip.distanceTo(knee) + knee.distanceTo(ankle)) * share;
  }

  /** How far the hips must come down for a leg to reach `to` (m). */
  beyond([thigh, shin, foot]: Leg, to: Vector3): number {
    thigh.getWorldPosition(hip);
    shin.getWorldPosition(knee);
    foot.getWorldPosition(ankle);
    const length = (hip.distanceTo(knee) + knee.distanceTo(ankle)) * STRAIGHTEST;
    const flat = Math.hypot(hip.x - to.x, hip.z - to.z);
    return hip.y - to.y - Math.sqrt(Math.max(0, length * length - flat * flat));
  }

  private readonly goals = [new Vector3(), new Vector3()] as const;
  /** Where the animation has a foot (world), before anything is moved. */
  goal(i: number): Vector3 {
    return this.goals[i]!;
  }

  /** `out`: the knee is turned so far round to the left from where it points (rad). */
  reach([thigh, shin, foot]: Leg, to: Vector3, out = 0): void {
    thigh.getWorldPosition(hip);
    shin.getWorldPosition(knee);
    foot.getWorldPosition(ankle);
    foot.getWorldQuaternion(sole);
    // The knee goes on bending the way it does.
    pole.copy(knee).multiplyScalar(2).sub(hip).sub(ankle);
    // A leg all but straight says little about which way that is: forwards, as the foot points.
    ahead.set(0, 0, 1).applyQuaternion(this.hips.getWorldQuaternion(q)).setY(0);
    pole.addScaledVector(ahead, 0.12);
    if (out !== 0) pole.applyAxisAngle(UP, out);
    solveTwoBone(hip, hip.distanceTo(knee), knee.distanceTo(ankle), to, pole, kneeTo, ankleTo);
    aimBone(thigh, hip, knee, kneeTo);
    shin.getWorldPosition(knee);
    foot.getWorldPosition(ankle);
    aimBone(shin, knee, ankle, ankleTo);
    setWorldRotation(foot, sole);
    foot.updateMatrixWorld(true);
  }

  /** A foot whose toes point down lies `share` of the way flat: standing so, they went into the ground. */
  levels([, , foot]: Leg, share: number): void {
    toes.setFromMatrixColumn(foot.matrixWorld, 1).normalize();
    if (toes.y > -0.01 || share <= 0) return;
    const down = Math.asin(Math.min(1, -toes.y));
    // Up about the line across the foot.
    toes.set(-toes.z, 0, toes.x).normalize();
    q.setFromAxisAngle(toes, down * share);
    setWorldRotation(foot, q.multiply(foot.getWorldQuaternion(sole)));
    foot.updateMatrixWorld(true);
  }
}
