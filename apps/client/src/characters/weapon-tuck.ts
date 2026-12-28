/**
 * A resting weapon is held out in front, half a metre and more: standing against somebody, it went
 * into their hip (#310). With a body close ahead, the forearm and hand turn it down along the leg.
 * On the skeleton, over whatever poses it; allocates nothing.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import type { Trunk } from './arm-stop';

export interface NearBody {
  readonly x: number;
  readonly z: number;
  /** An entity id, if it is known. */
  readonly id?: number;
  /** Its trunk as drawn, for arms to stop at (`arm-stop.ts`). */
  readonly trunk?: Trunk | null | undefined;
}

/** From this far between the two bodies (m) it begins, and at this it is all the way down. */
const FROM = 1.3;
const FULL = 1;
/** ... that much sooner for every m/s it closes in at (s): it has to be down before it is there. */
const SOON = 0.16;
/** Someone this far to the side (cosine from straight ahead) is not in its way. */
const AHEAD = 0.2;
/** How fast it comes and goes (1/s). */
const RATE = 28;
/** ... but it turns nothing faster than this (rad/s): out of a stagger the club flipped over in a frame. */
const TURNS = 12;
/** Where the forearm and the weapon hang when it is all the way down (rad from straight down). */
const FOREARM = 0.25;
const WEAPON = -0.3;

const at = new Vector3();
const ahead = new Vector3();
const side = new Vector3();
const from = new Vector3();
const turn = new Quaternion();
const parent = new Quaternion();
const q = new Quaternion();

export class WeaponTuck {
  private readonly root: Object3D;
  private readonly forearm: Object3D;
  private readonly hand: Object3D;
  private amount = 0;
  /** Which way round forearm and weapon pointed a frame ago (rad), and whether that is known. */
  private readonly was = new Float64Array(2);
  private known = false;
  /** How fast `amount` changes (1/s). */
  private readonly pace = new Float64Array(1);
  /** How far the two have to turn, all the way down (rad). */
  private readonly furthest = new Float64Array(1);

  constructor(root: Object3D, forearm: Object3D, hand: Object3D) {
    this.root = root;
    this.forearm = forearm;
    this.hand = hand;
  }

  /** `axis`: the way the weapon points out of the hand, in the hand's own frame. */
  update(
    dt: number,
    resting: boolean,
    speed: number,
    bodies: readonly NearBody[],
    axis: Vector3,
  ): void {
    const { hand, forearm } = this;
    let want = 0;
    if (resting && bodies.length > 0) {
      this.root.getWorldPosition(at);
      ahead.set(0, 0, -1).applyQuaternion(this.root.getWorldQuaternion(q));
      for (let i = 0; i < bodies.length; i++) {
        const dx = bodies[i]!.x - at.x;
        const dz = bodies[i]!.z - at.z;
        const flat = Math.sqrt(dx * dx + dz * dz);
        const far = flat - speed * SOON;
        if (far >= FROM || dx * ahead.x + dz * ahead.z < AHEAD * flat) continue;
        want = Math.max(want, Math.min(1, (FROM - far) / (FROM - FULL)));
      }
    }
    // A critically damped spring: it sets off as gently as it arrives. Forearm and hand together
    // keep to the limit.
    const most = TURNS / Math.max(1, this.furthest[0]!);
    const k = 1 / (1 + RATE * dt);
    const v = (this.pace[0]! + RATE * RATE * dt * (want - this.amount)) * k * k;
    this.pace[0] = Math.max(-most, Math.min(most, v));
    this.amount = Math.min(1, Math.max(0, this.amount + this.pace[0]! * dt));
    if (this.amount < 0.004) {
      if (want === 0) {
        this.amount = 0;
        this.pace[0] = 0;
        this.known = false;
      }
      return;
    }
    this.root.getWorldQuaternion(q);
    ahead.set(0, 0, -1).applyQuaternion(q);
    side.set(1, 0, 0).applyQuaternion(q);
    hand.updateWorldMatrix(true, false);
    hand.getWorldPosition(from).sub(forearm.getWorldPosition(at));
    this.furthest[0] = 0;
    this.lower(forearm, from, FOREARM, 0);
    from.copy(axis).transformDirection(hand.matrixWorld);
    this.lower(hand, from, WEAPON, 1);
    this.known = true;
  }

  /**
   * Turn `bone` so that `from` hangs at `angle` from straight down (rad, forwards). Always round the
   * front, whatever a walking arm is doing: the shortest way changes sides when it points up.
   * Once it has begun it goes on the way round it is, or it would change sides when it points back.
   */
  private lower(bone: Object3D, from: Vector3, angle: number, part: 0 | 1): void {
    let now = Math.atan2(from.dot(ahead), -from.y);
    if (this.known) now += 2 * Math.PI * Math.round((this.was[part]! - now) / (2 * Math.PI));
    else if (now < -Math.PI / 2) now += 2 * Math.PI;
    this.was[part] = now;
    this.furthest[0] = this.furthest[0]! + Math.abs(angle - now);
    this.turnBy(bone, turn.setFromAxisAngle(side, (angle - now) * this.amount));
  }

  private turnBy(bone: Object3D, by: Quaternion): void {
    if (!bone.parent) return;
    bone.parent.getWorldQuaternion(parent);
    q.copy(parent).conjugate();
    bone.quaternion.premultiply(parent).premultiply(by).premultiply(q);
    bone.updateMatrixWorld(true);
  }
}
