import { type Object3D, Quaternion, Vector3 } from 'three';

/** How soon a joint is where it is to be (1/s), and the most it turns for that (rad/s). */
const SOON = 15;
const MOST = 3.2;
const STEP = 1 / 240;

interface Joint {
  bone: Object3D;
  /** As it was drawn last, and how fast it turned. */
  drawn: Quaternion;
  turns: Vector3;
  /** How far it still is from where it is to be (axis times angle), and how fast that changes. */
  off: Vector3;
  rate: Vector3;
  /** It is the first of its limb: it keeps its way against the whole body, whatever the chest does. */
  first: boolean;
}

/**
 * Joints that go over from one thing the body does to the next (#326). Two clips that fade into each
 * other are at their quickest in the very first picture: let go of the stick, and a hand was 20 cm
 * further on in it. From such a switch on each joint keeps how far it is from its new place, and that
 * dies away evenly, never faster than an arm moves. (`characters/inertia.ts` does this for the blows,
 * in a set time however far it is, and with all the speed of the old move: out of a run the arm was
 * flung on by that.)
 */
export class GoingOver {
  private readonly joints: readonly Joint[];
  private known = false;
  private asked = false;
  private on = false;
  private hurry = 1;

  private readonly body: Object3D;

  /** `body`: what turns with the whole of it. `bones`: limb for limb, from the trunk out. */
  constructor(body: Object3D, bones: readonly Object3D[]) {
    this.body = body;
    this.joints = bones.map((bone) => ({
      bone,
      drawn: new Quaternion(),
      turns: new Vector3(),
      off: new Vector3(),
      rate: new Vector3(),
      first: !bones.includes(bone.parent!),
    }));
  }

  /** It is as its clips have it: nothing was drawn before. */
  reset(): void {
    this.known = this.asked = this.on = false;
  }

  /** From the next pose on it does something else. `hurry`: so much sooner there. */
  switches(hurry = 1): void {
    this.hurry = hurry;
    this.asked = this.known;
  }

  /**
   * The joints are posed as they are to be: leaves them as they are drawn. On its way over none turns
   * faster than `most` in all (rad/s), its new clip's own way there counted.
   */
  update(dt: number, most: number): void {
    if (!(dt > 0) && this.known && !this.on && !this.asked) return;
    let on = false;
    const soon = SOON * this.hurry;
    const fastest = MOST * this.hurry;
    most *= 0.75 + 0.25 * this.hurry;
    for (const joint of this.joints) {
      const { bone, drawn, turns, off, rate, first } = joint;
      // (Getting up, a chest that straightens took both arms up with it: the stick beside the head.)
      if (first) {
        bone
          .parent!.getWorldQuaternion(chest)
          .premultiply(this.body.getWorldQuaternion(now).invert());
        bone.quaternion.premultiply(chest);
      }
      if (this.asked) {
        toVector(now.copy(drawn).multiply(was.copy(bone.quaternion).invert()), off);
        // (In a hurry it is on its way at once.)
        rate
          .copy(turns)
          .addScaledVector(off, -soon * (this.hurry - 1))
          .clampLength(0, fastest);
      }
      if (this.asked || this.on) {
        for (let left = dt; left > 1e-6; left -= STEP) {
          const h = Math.min(left, STEP);
          rate.addScaledVector(off, -soon * soon * h).multiplyScalar(Math.exp(-2 * soon * h));
          rate.clampLength(0, fastest);
          off.addScaledVector(rate, h);
        }
        on ||= off.lengthSq() > 1e-6 || rate.lengthSq() > 1e-4;
        const angle = off.length();
        to.copy(bone.quaternion);
        if (angle > 1e-6)
          bone.quaternion.premultiply(
            now.setFromAxisAngle(axis.copy(off).divideScalar(angle), angle),
          );
        const goes = drawn.angleTo(bone.quaternion);
        if (goes > most * dt) {
          bone.quaternion.copy(now.copy(drawn).slerp(bone.quaternion, (most * dt) / goes));
          toVector(now.copy(bone.quaternion).multiply(to.invert()), off);
          on = true;
        }
      }
      if (dt > 0) {
        if (this.known)
          toVector(
            now.copy(bone.quaternion).multiply(was.copy(drawn).invert()),
            turns,
          ).divideScalar(dt);
        else turns.set(0, 0, 0);
      }
      drawn.copy(bone.quaternion);
      if (first) bone.quaternion.premultiply(chest.invert());
    }
    this.known = true;
    this.asked = false;
    this.on = on;
  }
}

/** Axis times angle, the short way round. */
function toVector(q: Quaternion, to: Vector3): Vector3 {
  const s = q.w < 0 ? -1 : 1;
  const n = Math.hypot(q.x, q.y, q.z);
  return to
    .set(q.x, q.y, q.z)
    .multiplyScalar(n < 1e-7 ? 2 * s : (2 * s * Math.atan2(n, q.w * s)) / n);
}

const chest = new Quaternion();
const now = new Quaternion();
const was = new Quaternion();
const to = new Quaternion();
const axis = new Vector3();
