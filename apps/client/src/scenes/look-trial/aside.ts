import { Bone, MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import { aimBone, setWorldRotation, solveTwoBone } from '../../characters/ik';
import type { Carry } from './carry';
import { FLASHLIGHT_LENGTH } from '../../engine/lighting/flashlight-model';

/** What the arm that holds the flashlight hangs on, and is. */
interface Arm {
  hips: Object3D;
  /** The two upper arms: between them is the top of the chest. */
  shoulders: readonly [left: Object3D, right: Object3D];
  upper: Object3D;
  fore: Object3D;
  hand: Object3D;
}

/** The clothed trunk about its middle line: how wide to each side, how deep, with room for the lamp (m). */
const WIDE = 0.26;
const DEEP = 0.2;
/** Which way the fist goes to clear it: ahead, and this much out to its own side. */
const OUT = 0.45;
const MOST = 0.45;

/**
 * With a weapon in the right hand the flashlight is in the left (#310), and a blow swings that arm
 * across the body: the lamp went through the chest (#326). Where it would, the fist goes further out,
 * and points the lamp the same way.
 *
 * A bone in that hand that moves no skin: whoever poses the arm brings the hand's matrices up to date
 * last, and then this has its say.
 */
export class Aside extends Bone {
  private readonly arm: Arm;
  private readonly carry: Carry;
  private busy = false;
  /** While the body is being posed: the arm is nowhere yet. */
  waits = false;

  /** `carry`: what brings the flashlight up in this hand. */
  constructor(arm: Arm, carry: Carry) {
    super();
    this.carry = carry;
    this.name = 'Aside';
    this.arm = arm;
  }

  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    if (this.busy || this.waits) return;
    const lamp = this.arm.hand.children.find((own) => own.name === 'flashlight');
    if (!lamp) return;
    this.busy = this.carry.waits = true;
    this.clears(lamp);
    this.busy = this.carry.waits = false;
  }

  private clears(lamp: Object3D): void {
    const { hips, shoulders, upper, fore, hand } = this.arm;
    lamp.updateWorldMatrix(false, false);
    low.setFromMatrixPosition(hips.matrixWorld);
    left.setFromMatrixPosition(shoulders[0].matrixWorld);
    top.setFromMatrixPosition(shoulders[1].matrixWorld);
    left.sub(top);
    top.addScaledVector(left, 0.5).sub(low);
    const tall = top.length();
    top.multiplyScalar(1 / tall);
    left.addScaledVector(top, -left.dot(top)).normalize();
    ahead.crossVectors(left, top);
    // How far the fist must go so that no part of the lamp is within the trunk.
    let far = 0;
    for (let i = 0; i <= 4; i++) {
      const p = part.set(0, (FLASHLIGHT_LENGTH * i) / 4, 0).applyMatrix4(lamp.matrixWorld);
      p.sub(low);
      const up = p.dot(top) / tall;
      if (up > 1.25 || up < -0.2) continue;
      const x = p.dot(left) / WIDE;
      const z = p.dot(ahead) / DEEP;
      // Along (OUT, 1): where that line leaves the trunk's round.
      const [dx, dz] = [OUT / WIDE, 1 / DEEP];
      const a = dx * dx + dz * dz;
      const b = x * dx + z * dz;
      const c = x * x + z * z - 1;
      if (c >= 0) continue;
      const ends = MathUtils.smoothstep(up, -0.2, 0) * (1 - MathUtils.smoothstep(up, 1, 1.25));
      far = Math.max(far, ((-b + Math.sqrt(b * b - a * c)) / a) * ends);
    }
    if (far < 1e-4) return;
    far = Math.min(far, MOST);
    shoulder.setFromMatrixPosition(upper.matrixWorld);
    elbow.setFromMatrixPosition(fore.matrixWorld);
    wrist.setFromMatrixPosition(hand.matrixWorld);
    hand.getWorldQuaternion(held);
    goal
      .copy(wrist)
      .addScaledVector(ahead, far)
      .addScaledVector(left, far * OUT);
    pole.copy(elbow).addScaledVector(shoulder, -0.5).addScaledVector(wrist, -0.5);
    pole.addScaledVector(left, 0.05).addScaledVector(top, -0.05).normalize();
    solveTwoBone(
      shoulder,
      shoulder.distanceTo(elbow),
      elbow.distanceTo(wrist),
      goal,
      pole,
      elbowTo,
      wristTo,
    );
    aimBone(upper, shoulder, elbow, elbowTo);
    upper.updateMatrixWorld(true);
    elbow.setFromMatrixPosition(fore.matrixWorld);
    wrist.setFromMatrixPosition(hand.matrixWorld);
    aimBone(fore, elbow, wrist, wristTo);
    fore.updateMatrixWorld(true);
    setWorldRotation(hand, held);
    hand.updateMatrixWorld(true);
  }
}

const [low, top, left, ahead, part, shoulder, elbow, wrist, goal, pole, elbowTo, wristTo] =
  Array.from({ length: 12 }, () => new Vector3()) as [
    Vector3,
    Vector3,
    Vector3,
    Vector3,
    Vector3,
    Vector3,
    Vector3,
    Vector3,
    Vector3,
    Vector3,
    Vector3,
    Vector3,
  ];
const held = new Quaternion();
