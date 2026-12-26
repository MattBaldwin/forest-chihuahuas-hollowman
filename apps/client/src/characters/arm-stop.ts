/**
 * An arm that strikes stops at the body it hits (#310). Swings are drawn to reach their target, and
 * one who lunges right up to it went through its chest to the elbow. Here wrist and forearm go no
 * further than the skin: the elbow bends, and shoulder and body stay where the blow has them.
 *
 * On the skeleton, over all that poses it. Allocates nothing per frame.
 */
import { type Object3D, Vector3 } from 'three';
import { aimBone, solveTwoBone } from './ik';

/** Somebody's trunk, as it is drawn: from the hips to the head. */
export interface Trunk {
  readonly hips: Object3D;
  readonly head: Object3D;
}
export type Arm = readonly [upper: Object3D, fore: Object3D, hand: Object3D];

/** A person's trunk to its skin, and how much further out the wrist stays: a fist's length (m). */
const SKIN = 0.15;
const FIST = 0.05;
/** Above the head and below the hips, this far on it is out of the way (m). */
const PAST = 0.14;
/** From a person's hips to their head (m). */
const PERSON = 0.66;
/** An arm is never pulled back further than this (m). */
const MOST = 0.45;
/** Someone's hips further off than this are out of reach (m). */
const NEAR = 1.9;
/** How fast it comes and goes with a blow (1/s). */
const RATE = 14;

const shoulder = new Vector3();
const elbow = new Vector3();
const wrist = new Vector3();
const low = new Vector3();
const high = new Vector3();
const p = new Vector3();
const back = new Vector3();
const pole = new Vector3();
const elbowTo = new Vector3();
const wristTo = new Vector3();

export class ArmStop {
  private readonly arms: readonly Arm[];
  /** How much of it is on (0..1); [1]: how far the last arm looked at has to come back (m). */
  private readonly state = new Float64Array(2);

  constructor(arms: readonly Arm[]) {
    this.arms = arms;
  }

  get active(): boolean {
    return this.state[0]! > 0;
  }

  /** `strikes`: a blow of its own is under way. */
  update(dt: number, strikes: boolean, bodies: readonly { readonly trunk?: Trunk | null }[]): void {
    const { state } = this;
    const step = RATE * dt;
    state[0] = strikes ? Math.min(1, state[0]! + step) : Math.max(0, state[0]! - step);
    if (state[0] === 0) return;
    for (let k = 0; k < bodies.length; k++) {
      const trunk = bodies[k]!.trunk;
      if (!trunk) continue;
      trunk.hips.getWorldPosition(low);
      for (let i = 0; i < this.arms.length; i++) this.stop(this.arms[i]!, trunk);
    }
  }

  private stop(arm: Arm, trunk: Trunk): void {
    const [upper, fore, hand] = arm;
    upper.getWorldPosition(shoulder);
    if ((shoulder.x - low.x) ** 2 + (shoulder.z - low.z) ** 2 > NEAR * NEAR) return;
    trunk.head.getWorldPosition(high);
    fore.getWorldPosition(elbow);
    hand.getWorldPosition(wrist);
    // Always back the way the arm came from: straight out of the body would change sides in it.
    back.set(shoulder.x - (low.x + high.x) / 2, 0, shoulder.z - (low.z + high.z) / 2);
    if (back.lengthSq() < 1e-6) return;
    back.normalize();
    const size = Math.min(1.2, low.distanceTo(high) / PERSON);
    this.state[1] = 0;
    this.inside(wrist, (SKIN + FIST) * size, 1);
    // The middle of the forearm goes about half as far as the wrist.
    p.copy(elbow).lerp(wrist, 0.5);
    this.inside(p, SKIN * size, 2);
    const by = Math.min(MOST, this.state[1]) * this.state[0]!;
    if (by < 1e-3) return;
    wrist.addScaledVector(back, by);
    // The elbow goes on bending the way it does; a straight arm's goes down.
    hand.getWorldPosition(p);
    pole.copy(elbow).multiplyScalar(2).sub(shoulder).sub(p);
    pole.y -= 0.06;
    solveTwoBone(
      shoulder,
      shoulder.distanceTo(elbow),
      elbow.distanceTo(p),
      wrist,
      pole,
      elbowTo,
      wristTo,
    );
    aimBone(upper, shoulder, elbow, elbowTo);
    fore.getWorldPosition(elbow);
    hand.getWorldPosition(p);
    aimBone(fore, elbow, p, wristTo);
  }

  /** How far `at` has to come back out of the trunk from `low` to `high`, if more than so far. */
  private inside(at: Vector3, radius: number, times: number): void {
    const { state } = this;
    const dx = high.x - low.x;
    const dy = high.y - low.y;
    const dz = high.z - low.z;
    const length = dx * dx + dy * dy + dz * dz || 1;
    const along = ((at.x - low.x) * dx + (at.y - low.y) * dy + (at.z - low.z) * dz) / length;
    const past = Math.max(0, -along, along - 1) * Math.sqrt(length);
    if (past >= PAST) return;
    const u = Math.min(1, Math.max(0, along));
    const x = at.x - (low.x + dx * u);
    const z = at.z - (low.z + dz * u);
    const behind = -(x * back.x + z * back.z);
    const aside = x * back.z - z * back.x;
    if (Math.abs(aside) >= radius) return;
    const by = (behind + Math.sqrt(radius * radius - aside * aside)) * (1 - past / PAST) * times;
    if (by > state[1]!) state[1] = by;
  }
}
