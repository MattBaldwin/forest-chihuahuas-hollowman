/**
 * A weapon that lands stops on the body it hits (#378). A swing is drawn to touch a round trunk; the
 * real one is wider, bent over or has an arm in the way, and a hand's width or two of the stick went
 * in, sometimes out of its back. Here, while it lies on whoever it struck, the wrist gives until it
 * is on the skin, and the arm for what the wrist cannot.
 *
 * On the skeleton, over all that poses it. Allocates nothing per frame.
 */
import { Quaternion, Vector3 } from 'three';
import { type Arm, bringWrist, type Trunk } from './arm-stop';
import type { BodySkin } from './body-skin';
import { setWorldRotation } from './ik';

/** Half its thickness (m), and the places along it that are looked at (shares of its length). */
const THICK = 0.018;
const ALONG = 12;
/** It stops from this phase of the swing on, and is let through over these. */
const STOPS = 0.8;
const THROUGH = [1.02, 1.6] as const;
/** Further in than this (m) it is on its way past, not on them. */
const FAR = 0.4;
/** The wrist gives this much (rad), for places at least so far from the hand (m); then the arm (m). */
const WRIST = 0.55;
const FROM_HAND = 0.2;
const ARM = 0.22;
const LOOKS = 8;
/** Its own legs it leaves by at most this (rad), so fast (rad/s). */
const ASIDE = 0.9;
const ASIDE_RATE = 5;
const NEAREST = 0.08;
/** Someone's hips further off than this are out of its reach (m). */
const NEAR = 2.4;

const UP = new Vector3(0, 1, 0);
const from = new Vector3();
const end = new Vector3();
const along = new Vector3();
const out = new Vector3();
const p = new Vector3();
const axis = new Vector3();
const turn = new Quaternion();
const now = new Quaternion();

const smooth = (a: number, b: number, v: number): number => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Where the weapon is: `share` of its length from the fist, to `out`. */
export type WeaponAt = (share: number, out: Vector3) => boolean;

export class StickStop {
  private readonly arm: Arm;
  private readonly at: WeaponAt;
  /** [0]: how deep the place found last is in (m); [1]: how far from the fist it is (m). */
  private readonly found = new Float64Array(2);
  /** How far it is held out from its own legs (rad). */
  private readonly aside = new Float64Array(1);

  constructor(arm: Arm, at: WeaponAt) {
    this.arm = arm;
    this.at = at;
  }

  /** `phase`: how far the blow is; `across`: 1 it sweeps to its right, -1 to its left, 0 down. */
  update(
    phase: number,
    across: number,
    bodies: readonly { readonly trunk?: Trunk | null }[],
  ): void {
    const firm = phase < STOPS ? 0 : 1 - smooth(THROUGH[0], THROUGH[1], phase);
    if (firm <= 0) return;
    const hand = this.arm[2];
    hand.getWorldPosition(from);
    for (let k = 0; k < bodies.length; k++) {
      const trunk = bodies[k]!.trunk;
      if (!trunk?.skin) continue;
      trunk.hips.getWorldPosition(p);
      if ((p.x - from.x) ** 2 + (p.z - from.z) ** 2 > NEAR * NEAR) continue;
      trunk.skin.pose();
      // (An arm in the way is swept along; behind it, the stick would stop short of who it hits.)
      trunk.skin.noArms = true;
      this.stop(trunk.skin, across, firm);
      trunk.skin.noArms = false;
    }
  }

  /**
   * Hanging at its side, it goes past its own legs, not through them. `right`: the body's right
   * (world); `free`: no blow under way that has it where it must be.
   */
  clearOwn(dt: number, skin: BodySkin, right: Vector3, free: boolean): void {
    if (!free && this.aside[0] === 0) return;
    if (!this.at(0, from) || !this.at(1, end)) return;
    this.aim(right);
    let want = 0;
    if (free) {
      skin.pose();
      skin.legsOnly = true;
      const { found } = this;
      // (Turned, another place on it may be the deepest.)
      for (let i = 0; i < 3 && this.inside(skin); i++) {
        const by = Math.min(ASIDE - want, Math.atan2(found[0]!, Math.max(NEAREST, found[1]!)));
        if (by < 1e-3) break;
        want += by;
        this.wristBy(by);
        this.at(1, end);
        // (On round the same way: past `right`, towards it would be back again, and taking the turn
        // back below would double it.)
        along.subVectors(end, from).normalize();
        out.crossVectors(axis, along).normalize();
      }
      skin.legsOnly = false;
    }
    const most = ASIDE_RATE * dt;
    const was = this.aside[0]!;
    const goes = was + Math.max(-most, Math.min(most, want - was));
    this.aside[0] = goes;
    if (Math.abs(goes - want) > 1e-4) this.wristBy(goes - want);
  }

  /** The way it points, and `out`: square to it, towards `right`. */
  private aim(right: Vector3): void {
    along.subVectors(end, from).normalize();
    out.copy(right).addScaledVector(along, -right.dot(along)).normalize();
  }

  /** Turn the wrist so that the weapon goes `by` (rad) towards `out`. */
  private wristBy(by: number): void {
    const hand = this.arm[2];
    turn.setFromAxisAngle(axis.crossVectors(along, out).normalize(), by);
    setWorldRotation(hand, hand.getWorldQuaternion(now).premultiply(turn));
    hand.updateMatrixWorld(true);
  }

  private stop(skin: BodySkin, across: number, firm: number): void {
    const hand = this.arm[2];
    const { found } = this;
    let wrist = WRIST;
    let arm = ARM;
    for (let i = 0; i < LOOKS; i++) {
      if (!this.deepest(skin, across)) return;
      const deep = found[0]! * firm;
      if (deep < 1e-3) return;
      if (wrist > 1e-3 && found[1]! > FROM_HAND) {
        const by = Math.min(wrist, deep / found[1]!);
        wrist -= by;
        this.wristBy(by);
        // (All it could still give is not all it should have.)
        if (firm < 1) return;
      } else if (arm > 1e-3) {
        const by = Math.min(arm, deep);
        arm -= by;
        bringWrist(this.arm, hand.getWorldPosition(p).addScaledVector(out, by));
        if (firm < 1) return;
      } else return;
    }
  }

  /** The place on it that has the furthest to go back out, the way it came (`found`). */
  private deepest(skin: BodySkin, across: number): boolean {
    if (!this.at(0, from) || !this.at(1, end)) return false;
    along.subVectors(end, from);
    const length = along.length();
    along.divideScalar(Math.max(1e-6, length));
    if (across === 0) out.copy(UP).addScaledVector(along, -along.y).normalize();
    else out.crossVectors(UP, along).normalize().multiplyScalar(across);
    return this.inside(skin);
  }

  private inside(skin: BodySkin): boolean {
    const length = from.distanceTo(end);
    const { found } = this;
    found[0] = 0;
    for (let i = 0; i <= ALONG; i++) {
      p.lerpVectors(from, end, i / ALONG);
      if (!skin.holds(p, THICK)) continue;
      const d = skin.toSkin(p, out, FAR, THICK);
      if (Number.isNaN(d) || d <= found[0]!) continue;
      found[0] = d;
      found[1] = (i / ALONG) * length;
    }
    return found[0]! > 0;
  }
}
