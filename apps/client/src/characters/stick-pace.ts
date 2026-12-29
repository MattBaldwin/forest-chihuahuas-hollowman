/**
 * How fast a stick is brought up for the next blow (#372). What the last blow was still doing with it,
 * going round to the others, lying on whom it hit, fades while the next one draws back; both at once
 * whirled its end two metres between two pictures. Here fist and stick go no further in the time of a
 * picture than in the recorded blows, but for the strike itself.
 *
 * On the skeleton, over all that brings the weapon somewhere. Allocates nothing per frame.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import { type Arm, bringWrist } from './arm-stop';
import { setWorldRotation } from './ik';
import { Lately } from './lately';
import type { WeaponAt } from './stick-stop';

/** How fast the fist goes, and the stick's end, from the body (m/s). */
const FIST = 15;
const END = 43;
/** Between these phases of a blow it goes as fast as the blow does: that has to be there in time. */
const STRIKES = [0.55, 2.2] as const;
const TRIES = 8;
const LOOKS = 3;

const fist = new Vector3();
const end = new Vector3();
const wasFist = new Vector3();
const wasEnd = new Vector3();
const way = new Vector3();
const p = new Vector3();
const q = new Vector3();
const turn = new Quaternion();
const part = new Quaternion();
const now = new Quaternion();

export class StickPace {
  private readonly root: Object3D;
  private readonly arm: Arm;
  private readonly weapon: WeaponAt;
  /** Where fist and stick's end were drawn, in the root's frame. */
  private readonly was = new Lately();

  constructor(root: Object3D, arm: Arm, weapon: WeaponAt) {
    this.root = root;
    this.arm = arm;
    this.weapon = weapon;
  }

  /** `on`: it stands and fights; `phase`: how far its blow is (4: none). */
  update(dt: number, on: boolean, phase: number): void {
    const { root, was } = this;
    if (!on || !this.weapon(0, fist) || !this.weapon(1, end)) {
      was.forget();
      return;
    }
    root.worldToLocal(fist);
    root.worldToLocal(end);
    was.age(dt);
    if (!was.empty && (phase < STRIKES[0] || phase >= STRIKES[1])) {
      const time = was.recall(wasFist, wasEnd);
      const far = fist.distanceTo(wasFist);
      const swung = end.distanceTo(wasEnd);
      if (far > FIST * time || swung > END * time) {
        // The stick from where the fist is, as it was and as it is to be.
        const long = way.copy(end).sub(fist).length();
        way.divideScalar(long);
        p.copy(wasEnd).sub(wasFist).normalize();
        turn.setFromUnitVectors(p, way);
        q.copy(fist);
        for (let u = Math.min(1, (FIST * time) / Math.max(far, 1e-6)), i = 0; i < TRIES; i++) {
          fist.lerpVectors(wasFist, q, u);
          part.identity().slerp(turn, u);
          way.copy(p).applyQuaternion(part);
          end.copy(fist).addScaledVector(way, long);
          if (end.distanceTo(wasEnd) <= END * time) break;
          u *= 0.85;
        }
        this.bring();
      }
    }
    was.put(fist, end);
  }

  /** Fist and stick to `fist` and `end`. */
  private bring(): void {
    const hand = this.arm[2];
    this.root.localToWorld(wasFist.copy(fist));
    this.root.localToWorld(wasEnd.copy(end));
    way.copy(wasEnd).sub(wasFist).normalize();
    for (let i = 0; i < LOOKS; i++) {
      this.weapon(0, p);
      this.weapon(1, q);
      turn.setFromUnitVectors(q.sub(p).normalize(), way);
      setWorldRotation(hand, hand.getWorldQuaternion(now).premultiply(turn));
      hand.updateMatrixWorld(true);
      this.weapon(0, p);
      bringWrist(this.arm, hand.getWorldPosition(q).add(wasFist).sub(p));
    }
  }
}
