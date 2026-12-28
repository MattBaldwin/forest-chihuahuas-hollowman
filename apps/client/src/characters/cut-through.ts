/**
 * A blow that hits several goes round to all of them (#310, #372). A captured swing folds its arm up
 * and in as soon as it has touched somebody, so whoever stood further on in the sim's sweep bled with
 * the stick a metre away. Here fist and stick keep the pose they touched the first in, carried round
 * the body's upright as far as the last; then the swing's own follow-through has them again.
 *
 * On the skeleton, over all that poses it and before `StickReach`. Allocates nothing per frame.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import { type Arm, bringWrist, type Trunk } from './arm-stop';
import { setWorldRotation } from './ik';
import type { WeaponAt } from './stick-stop';

/** How fast it goes round (rad/s), and the share of that on its first frame. */
const ROUND = 15;
const SETS_OFF = 0.6;
/** So far past the last of them (rad); how long it then takes back into the swing (s). */
const PAST = 0.2;
const LETS_GO = 0.12;
/** The fist is held out at least so far from the upright (m, at a person's size). */
const HELD_OUT = 0.46;
const OUT_RATE = 6;
/** The stick, trailing the fist as it touches the first, has caught up with it in this (s). */
const UNCOILS = 0.11;
const LOOKS = 3;

const UP = new Vector3(0, 1, 0);
const fist = new Vector3();
const tip = new Vector3();
const p = new Vector3();
const q = new Vector3();
const cur = new Vector3();
const want = new Vector3();
const turn = new Quaternion();
const now = new Quaternion();

export class CutThrough {
  private readonly root: Object3D;
  private readonly arm: Arm;
  private readonly weapon: WeaponAt;
  /** Where fist and tip were drawn last, or as it set off: in the root's frame. */
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  /** [0]: how far round it is (rad); [1]: how far it goes; [2]: how much is on; [3]: further out (m);
   * [4]: how far the stick has caught up with the fist. */
  private readonly state = new Float64Array(5);
  private swing = -1;
  private rate = 0;

  constructor(root: Object3D, arm: Arm, weapon: WeaponAt) {
    this.root = root;
    this.arm = arm;
    this.weapon = weapon;
  }

  get active(): boolean {
    return this.state[2]! > 0;
  }

  /** It has further to go in blow `swing`, or has yet to set off in it. */
  goesOn(swing: number): boolean {
    return swing !== this.swing || this.state[2] === 1;
  }

  /**
   * `onward`: how far to its left the last of those in its way stands (rad), once it has touched the
   * first; `swing`: which blow this is; `due`: somebody whom the authority says it hit, and who has
   * not been touched yet; `across`: 1 it sweeps to its right, -1 to its left.
   */
  update(
    dt: number,
    onward: number | undefined,
    swing: number,
    due: Trunk | null,
    across: number,
  ): void {
    const { state } = this;
    if (due && across !== 0) {
      this.root.worldToLocal(due.hips.getWorldPosition(p));
      const at = Math.atan2(-p.x, -p.z);
      if (onward === undefined || (at - onward) * across < 0) onward = at;
      // Further on than it was going: on it goes.
      if (state[2]! > 0 && swing === this.swing) {
        const round = at - Math.atan2(-this.from.x, -this.from.z);
        const way = Math.atan2(Math.sin(round), Math.cos(round));
        if (way * across < 0 && Math.abs(way) + PAST > Math.abs(state[1]!))
          state[1] = way - across * PAST;
      }
    }
    if (onward !== undefined && swing !== this.swing) {
      this.swing = swing;
      // (Root frames look down −Z; a turn about the upright by + goes to the left.)
      const round = onward - Math.atan2(-this.from.x, -this.from.z);
      const way = Math.atan2(Math.sin(round), Math.cos(round));
      // (Behind it already: it does not come back for them.)
      if (across !== 0 && way * across > 0) return;
      state[0] = 0;
      state[1] = way + Math.sign(way) * PAST;
      state[2] = 1;
      state[3] = 0;
      state[4] = 0;
      this.rate = SETS_OFF;
    }
    if (state[2]! <= 0) return;
    const left = state[1]! - state[0]!;
    const step = ROUND * this.rate * dt;
    this.rate = 1;
    state[0]! += Math.max(-step, Math.min(step, left));
    if (Math.abs(left) <= step) state[2] = Math.max(0, state[2]! - dt / LETS_GO);
    if (state[2]! <= 0) return;
    const flat = Math.hypot(this.from.x, this.from.z);
    state[3] = Math.min(Math.max(0, HELD_OUT - flat), state[3]! + OUT_RATE * dt * HELD_OUT);
    p.set(this.from.x, 0, this.from.z).multiplyScalar(state[3]! / (flat || 1));
    this.place(this.from, fist);
    this.place(this.to, tip);
    // The wrist lets the stick catch up: trailing as it touched the first, straight out before long.
    state[4] = Math.min(1, state[4]! + dt / UNCOILS);
    want.copy(tip).sub(fist);
    const long = want.length();
    this.root.getWorldPosition(p);
    p.set(fist.x - p.x, 0, fist.z - p.z).normalize();
    const lag = Math.atan2(want.x * p.z - want.z * p.x, want.x * p.x + want.z * p.z);
    want.applyAxisAngle(UP, -lag * state[4]!);
    tip.copy(fist).addScaledVector(want.normalize(), long);
    this.weapon(0, q);
    this.weapon(1, cur);
    const u = state[2]!;
    const on = u * u * (3 - 2 * u);
    fist.lerpVectors(q, fist, on);
    want.copy(tip).sub(fist).normalize();
    tip.copy(cur).sub(q).normalize();
    want.lerpVectors(tip, want, on).normalize();
    const hand = this.arm[2];
    for (let i = 0; i < LOOKS; i++) {
      this.weapon(0, q);
      this.weapon(1, cur);
      cur.sub(q).normalize();
      turn.setFromUnitVectors(cur, want);
      setWorldRotation(hand, hand.getWorldQuaternion(now).premultiply(turn));
      hand.updateMatrixWorld(true);
      this.weapon(0, q);
      bringWrist(this.arm, hand.getWorldPosition(cur).add(fist).sub(q));
    }
  }

  /** As it is drawn, last of all: where the next blow sets off from. */
  seen(): void {
    if (this.active || !this.weapon(0, fist) || !this.weapon(1, tip)) return;
    this.from.copy(this.root.worldToLocal(fist));
    this.to.copy(this.root.worldToLocal(tip));
  }

  /** `at` (the root's frame), as far out and round as it is now, to `out` (world). */
  private place(at: Vector3, out: Vector3): void {
    out.copy(at).add(p).applyAxisAngle(UP, this.state[0]!);
    this.root.localToWorld(out);
  }
}
