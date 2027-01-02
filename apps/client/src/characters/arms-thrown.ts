/**
 * A blow that staggers a body throws its arms (#310): the trunk goes from under them, so both fly up
 * and out to the sides, the one on the side the blow came from higher, and come down again as it
 * finds its feet. Without it the heaviest blow moved the head like a light one, over arms that hung.
 *
 * On the skeleton, over all that poses it. Allocates nothing per frame.
 */
import { type Object3D, Vector3 } from 'three';
import { aimBone } from './ik';

/** Up in so long (s), there until then, and down again by the end. */
const UP = 0.12;
const STAYS = 0.16;
const ENDS = 0.46;
/** How much of the way an upper arm and a forearm go: the forearm trails. */
const UPPER = 0.85;
const FORE = 0.8;
/** The forearm comes this much later (s), and the lower arm after the higher one. */
const TRAILS = 0.035;
const SECOND = 0.05;
/**
 * Where to, [the lower arm, the higher one]: out to the side, ahead (the trunk goes back from them)
 * and up. Never both level and straight out: that is the pose of a body nobody has posed yet. So one
 * elbow stays low, the other goes over the shoulder, and both forearms bend.
 */
const UPPER_OUT = [1, 0.8] as const;
const UPPER_AHEAD = [0.3, 0.75] as const;
const UPPER_UP = [-0.6, 0.1] as const;
const FORE_OUT = [1, 0.25] as const;
const FORE_AHEAD = [0.6, 0.5] as const;
const FORE_UP = [0.45, 1.4] as const;
/** It is on its way in the very picture the blow lands in (s). */
const FIRST = 0.01;

const ease = (u: number): number => {
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
};
/** How far out at `t`: fast up, slower down. */
const out = (t: number): number =>
  Math.min(1, Math.max(0, t / UP)) * (1 - ease((t - STAYS) / (ENDS - STAYS)));

type Arm = readonly [upper: Object3D, fore: Object3D, hand: Object3D];
const shoulder = new Vector3();
const other = new Vector3();
const joint = new Vector3();
const to = new Vector3();
const side = new Vector3();
const ahead = new Vector3();
const way = new Vector3();

export class ArmsThrown {
  private readonly arms: readonly [left: Arm, right: Arm];
  /** [0]: since the blow (s). [1]: how much of it is left, once the body has something else to do. */
  private readonly time = new Float64Array([Number.POSITIVE_INFINITY, 0]);
  /** The arm that flies higher. */
  private higher = 0;

  constructor(arms: readonly [left: Arm, right: Arm]) {
    this.arms = arms;
  }

  get active(): boolean {
    return this.time[0]! < ENDS + TRAILS + SECOND && this.time[1]! > 0.01;
  }

  /** A blow staggers it, or moves it by a `share` of that; `twist` as in the jolt (−1 turns it left, 1 right). */
  hit(twist: number, share = 1): void {
    // (Thrown already, they go on from where they are.)
    this.time[0] = this.active ? Math.min(this.time[0]!, UP * out(this.time[0]!)) : FIRST;
    this.time[1] = this.time[0] === FIRST ? share : Math.max(share, this.time[1]!);
    this.higher = twist > 0 ? 0 : 1;
  }

  /** `free`: its arms have nothing else to do. */
  update(dt: number, free: boolean): void {
    if (!this.active) return;
    this.time[0] = this.time[0]! + dt;
    if (!free) this.time[1] = Math.max(0, this.time[1]! - dt * 14);
    for (let i = 0; i < 2; i++) {
      const [upper, fore, hand] = this.arms[i]!;
      upper.updateWorldMatrix(true, true);
      upper.getWorldPosition(shoulder);
      side.copy(shoulder).sub(this.arms[1 - i]![0].getWorldPosition(other));
      side.y = 0;
      side.normalize();
      const s = i === 0 ? 1 : -1;
      // Level and square to the shoulders, ahead of them.
      ahead.set(-side.z * s, 0, side.x * s);
      const h = i === this.higher ? 1 : 0;
      const t = this.time[0]! - (h === 1 ? 0 : SECOND);
      way.copy(side).multiplyScalar(UPPER_OUT[h]).addScaledVector(ahead, UPPER_AHEAD[h]);
      way.y = UPPER_UP[h];
      fore.getWorldPosition(joint);
      aimBone(upper, shoulder, joint, to.copy(shoulder).add(way), out(t) * this.time[1]! * UPPER);
      way.copy(side).multiplyScalar(FORE_OUT[h]).addScaledVector(ahead, FORE_AHEAD[h]);
      way.y = FORE_UP[h];
      fore.getWorldPosition(joint);
      hand.getWorldPosition(other);
      aimBone(fore, joint, other, to.copy(joint).add(way), out(t - TRAILS) * this.time[1]! * FORE);
    }
  }
}
