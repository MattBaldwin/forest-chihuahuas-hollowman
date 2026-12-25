/**
 * A resting weapon is held out in front, half a metre and more: standing against somebody, it went
 * into their hip (#310). With a body close ahead, the forearm and hand turn it down along the leg.
 * On the skeleton, over whatever poses it; allocates nothing.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';

export interface NearBody {
  readonly x: number;
  readonly z: number;
}

/** From this far between the two bodies (m) it begins, and at this it is all the way down. */
const FROM = 1.3;
const FULL = 1;
/** ... that much sooner for every m/s it closes in at (s): it has to be down before it is there. */
const SOON = 0.16;
/** Someone this far to the side (cosine from straight ahead) is not in its way. */
const AHEAD = 0.2;
/** How fast it comes and goes (1/s). */
const RATE = 14;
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
    this.amount += (want - this.amount) * (1 - Math.exp(-RATE * dt));
    if (this.amount < 0.004) {
      if (want === 0) this.amount = 0;
      return;
    }
    this.root.getWorldQuaternion(q);
    ahead.set(0, 0, -1).applyQuaternion(q);
    side.set(1, 0, 0).applyQuaternion(q);
    hand.updateWorldMatrix(true, false);
    hand.getWorldPosition(from).sub(forearm.getWorldPosition(at));
    this.lower(forearm, from, FOREARM);
    from.copy(axis).transformDirection(hand.matrixWorld);
    this.lower(hand, from, WEAPON);
  }

  /**
   * Turn `bone` so that `from` hangs at `angle` from straight down (rad, forwards). Always round the
   * front, whatever a walking arm is doing: the shortest way changes sides when it points up.
   */
  private lower(bone: Object3D, from: Vector3, angle: number): void {
    let now = Math.atan2(from.dot(ahead), -from.y);
    if (now < -Math.PI / 2) now += 2 * Math.PI;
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
