/**
 * Joins one animation to the next without a jump (#310): "inertialization". A cross-fade plays two
 * animations at once and averages them, so a fast move turns soft and a cut shows. Here only the
 * new animation plays. At the switch, how far each bone is from where the new animation wants it,
 * and how fast it was turning, is written down; that difference then dies away over a fraction of
 * a second. The body leaves the old move at the angle and speed it had, and arrives in the new
 * one, whatever either of them was.
 *
 * It works on bone transforms after everything that poses the body, so any switch can use it:
 * into a swing, out of it, into a stagger. Nothing is allocated per frame.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';

/** Rotation vector xyz, its speed xyz, then the same for position. */
const STRIDE = 12;
/** A join gives a bone this long for each radian it has to turn (s), up to `LONGEST` (s). */
const PER_RADIAN = 0.12;
const LONGEST = 0.32;
/** The most a switch carries of a bone's speed (rad, as if it ran on for the whole join). */
const MAX_CARRY = 5;
/** How evenly an `even` join goes (0: from rest to rest .. 1: at one speed). */
const EVEN = 1;
/** ... and a bone given longer (`leisure`): spread over its pictures, not most of it in the middle one. */
const LATE_EVEN = 0.6;

const q = new Quaternion();
const p = new Quaternion();
const v: [number, number, number] = [0, 0, 0];
const swing = new Quaternion();
const was = new Vector3();
const will = new Vector3();

/** The rotation vector (axis times angle, the short way) of `q`, into `out`. */
function toVector(q: Quaternion, out: [number, number, number]): void {
  const s = q.w < 0 ? -1 : 1;
  const n = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z);
  const k = n < 1e-7 ? 2 : (2 * Math.atan2(n, q.w * s)) / n;
  out[0] = q.x * s * k;
  out[1] = q.y * s * k;
  out[2] = q.z * s * k;
}

function fromVector(x: number, y: number, z: number, out: Quaternion): Quaternion {
  const angle = Math.sqrt(x * x + y * y + z * z);
  const k = angle < 1e-7 ? 0.5 : Math.sin(angle / 2) / angle;
  return out.set(x * k, y * k, z * k, Math.cos(angle / 2));
}

export class Inertializer {
  private readonly bones: readonly Object3D[];
  /** The difference still to die away, as it was at the switch. */
  private readonly from: Float64Array;
  /** Last shown pose, and its speeds (quaternion xyzw, position xyz; then rotation and position). */
  private readonly shown: Float64Array;
  private readonly speed: Float64Array;
  /** The target of the frame of the switch, until the next frame tells how fast it moves. */
  private readonly target: Float64Array;
  private seconds = 0;
  private t = Number.POSITIVE_INFINITY;
  private requested = 0;
  private settling = false;
  private known = false;

  /** The bones that may be asked to join faster than the rest (see `request`). */
  private readonly quick: readonly boolean[];
  /** The bones that may be given longer than the rest (see `request`). */
  private readonly late: readonly boolean[];
  private leisure = 1;
  private requestedLeisure = 1;
  private haste = 1;
  private requestedHaste = 1;
  /** Where each limb bone points, in its own space; null for the rest. */
  private readonly along: readonly (Vector3 | null)[];
  private broken = false;
  private requestedBroken = false;
  private onward = false;
  private requestedOnward = false;
  private requestedFixed = false;
  private even = false;
  private requestedEven = false;
  private longest = LONGEST;

  constructor(
    bones: readonly Object3D[],
    quick: (bone: Object3D) => boolean = () => false,
    limb: (bone: Object3D) => boolean = () => false,
    late: (bone: Object3D) => boolean = () => false,
  ) {
    this.bones = bones;
    this.quick = bones.map(quick);
    this.late = bones.map(late);
    this.along = bones.map((b) =>
      limb(b) && b.children[0] ? b.children[0].position.clone().normalize() : null,
    );
    this.from = new Float64Array(bones.length * STRIDE);
    this.shown = new Float64Array(bones.length * 7);
    this.speed = new Float64Array(bones.length * 6);
    this.target = new Float64Array(bones.length * 7);
  }

  /**
   * The animation is about to change: take `seconds` to join the new one. `haste`: how many times
   * faster the `quick` bones do. Legs setting off from a stand need it, or the foot has travelled
   * before the join lets it lift. `Infinity`: they need no join at all (the walk had them, and
   * keeps them); a join would only make the feet slide. `broken`: the old move is broken off, not
   * followed through: the limbs drop its speed, and go the short way to where the new one points
   * them. (The shortest turn also undoes their roll, and may take a hand round over the head.)
   * `onward`: the new move goes on from where the old one is (the next blow of a chain): it keeps
   * its own speed from the first frame, and only what the two differ by dies away. Held back to
   * the speed of a body standing in a hit pause, it had to make its whole way up in two frames.
   * `longest`: the most a far way may stretch it to (s); back to standing there is no hurry.
   * `fixed`: it takes `seconds` however far it has to go (a blow is due); else the further, the longer.
   * `even`: at much the same speed all the way: over a few frames, or the middle one has most of it.
   * `leisure`: how many times longer the `late` bones take. A blow is due in a tenth of a second, and
   * the arm that strikes has to be there; the other one, flung up with it, was a picture or two of its own.
   */
  request(
    seconds: number,
    haste = 1,
    broken = false,
    onward = false,
    fixed = false,
    longest = LONGEST,
    even = false,
    leisure = 1,
  ): void {
    this.requestedLeisure = leisure;
    this.requestedEven = even;
    this.longest = longest;
    this.requestedFixed = fixed || onward;
    this.requestedOnward = onward;
    this.requestedBroken = broken;
    this.requestedHaste = haste;
    this.requested = Math.max(this.requested, seconds);
  }

  /** The next join shows the new move in its first picture already: somebody has just pressed for it. */
  atOnce(): void {
    this.promptly = true;
  }
  private promptly = false;

  /** What it was at is over: the next join sets off from rest, where the body is. */
  halt(): void {
    this.speed.fill(0);
  }

  /** Nothing changes after all: what was asked for since the last frame is not joined. */
  cancel(): void {
    this.requested = 0;
  }

  /** What is shown is the pose the bones hold now, other layers' part in it included. */
  look(): void {
    const { bones, shown } = this;
    if (!this.known) return;
    for (let i = 0, k = 0; i < bones.length; i++, k += 7) {
      bones[i]!.quaternion.toArray(shown as unknown as number[], k);
      bones[i]!.position.toArray(shown as unknown as number[], k + 4);
    }
  }

  /** Forget the pose shown (a teleport, a body just built): the next frame is taken as it is. */
  reset(): void {
    this.known = false;
    this.requested = 0;
    this.t = Number.POSITIVE_INFINITY;
  }

  get active(): boolean {
    return this.t < this.seconds * this.leisure;
  }

  /** The bones hold the new animation's pose; leave them where the body should be drawn. */
  update(dt: number): void {
    if (!(dt > 0)) {
      // Time stands still (a hit pause): so does the body, whatever was asked for meanwhile. It
      // sets off again from rest.
      if (this.known) this.write();
      this.speed.fill(0);
      if (this.settling && this.requested === 0) this.dropSpeed();
      return;
    }
    if (this.known && this.requested > 0) this.begin(dt);
    else if (this.settling) this.learnTargetSpeed(dt);
    this.requested = 0;
    if (this.active) {
      this.t += dt;
      this.apply();
    }
    this.record(dt);
  }

  private begin(dt: number): void {
    const { bones, from, shown, speed, target } = this;
    // On its way out of a move broken off, a limb is swung and rolled apart: the two together are
    // no speed of the arm's, and to run on with it threw the hand most of a metre in one frame.
    const brokenOff = this.broken && this.active;
    if (brokenOff) speed.fill(0);
    // No join at all is for bones that are where the walk wants them. Still on their way there out of
    // the last move, they would be put down in one frame, and all the body hangs from the hips: they go with the rest.
    this.haste =
      this.active && this.haste < Infinity
        ? Math.min(this.haste, this.requestedHaste)
        : this.requestedHaste;
    this.seconds = this.requested;
    this.leisure = this.requestedLeisure;
    this.broken = this.requestedBroken;
    this.onward = this.requestedOnward;
    this.even = this.requestedEven;
    let furthest = 0;
    // The difference is measured where the old motion would be this frame.
    // (With no motion to run on with, it sets off at once.)
    this.t = brokenOff || this.promptly ? 0 : -dt;
    this.promptly = false;
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i]!;
      const s = i * 7;
      const w = i * 6;
      const f = i * STRIDE;
      b.quaternion.toArray(target as unknown as number[], s);
      b.position.toArray(target as unknown as number[], s + 4);
      fromVector(speed[w]! * dt, speed[w + 1]! * dt, speed[w + 2]! * dt, q);
      q.multiply(p.fromArray(shown as unknown as number[], s));
      q.multiply(p.copy(b.quaternion).conjugate());
      toVector(q, v);
      furthest = Math.max(furthest, v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
      from[f] = v[0];
      from[f + 1] = v[1];
      from[f + 2] = v[2];
      from[f + 3] = speed[w]!;
      from[f + 4] = speed[w + 1]!;
      from[f + 5] = speed[w + 2]!;
      const along = this.along[i];
      if (this.broken && along) {
        p.fromArray(shown as unknown as number[], s);
        swing.setFromUnitVectors(
          will.copy(along).applyQuaternion(b.quaternion),
          was.copy(along).applyQuaternion(p),
        );
        toVector(swing, v);
        for (let k = 0; k < 3; k++) from[f + k] = v[k]!;
        // What is left is the roll.
        q.copy(b.quaternion).conjugate().premultiply(p).premultiply(swing.conjugate());
        toVector(q, v);
        for (let k = 0; k < 3; k++) from[f + 3 + k] = v[k]!;
      }
      from[f + 6] = shown[s + 4]! + speed[w + 3]! * dt - b.position.x;
      from[f + 7] = shown[s + 5]! + speed[w + 4]! * dt - b.position.y;
      from[f + 8] = shown[s + 6]! + speed[w + 5]! * dt - b.position.z;
      from[f + 9] = speed[w + 3]!;
      from[f + 10] = speed[w + 4]!;
      from[f + 11] = speed[w + 5]!;
    }
    if (!this.requestedFixed)
      this.seconds = Math.max(
        this.seconds,
        Math.min(this.longest, (Math.sqrt(furthest) * PER_RADIAN * this.longest) / LONGEST),
      );
    this.settling = true;
    if (!this.onward) return;
    // From the next frame on, the new move's own speed.
    this.settling = false;
    for (let i = 0; i < bones.length; i++) {
      from.fill(0, i * STRIDE + 3, i * STRIDE + 6);
      from.fill(0, i * STRIDE + 9, i * STRIDE + 12);
    }
  }

  /**
   * The body was held still right after the switch: the speed it came in with is gone. (Else it set
   * off out of a heavy blow's pause at the speed of the lunge that blow had stopped.)
   */
  private dropSpeed(): void {
    const { from } = this;
    for (let i = 0; i < this.bones.length; i++) {
      const f = i * STRIDE;
      if (!(this.broken && this.along[i])) from.fill(0, f + 3, f + 6);
      from.fill(0, f + 9, f + 12);
    }
  }

  /** One frame on, the new animation's own speed shows: only the rest of the old speed is carried. */
  private learnTargetSpeed(dt: number): void {
    const { bones, from, target } = this;
    this.settling = false;
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i]!;
      const s = i * 7;
      const f = i * STRIDE;
      q.copy(b.quaternion).multiply(p.fromArray(target as unknown as number[], s).conjugate());
      toVector(q, v);
      const rolls = this.broken && this.along[i] !== null;
      if (!rolls) for (let k = 0; k < 3; k++) from[f + 3 + k]! -= v[k]! / dt;
      from[f + 9]! -= (b.position.x - target[s + 4]!) / dt;
      from[f + 10]! -= (b.position.y - target[s + 5]!) / dt;
      from[f + 11]! -= (b.position.z - target[s + 6]!) / dt;
      const carry = Math.hypot(from[f + 3]!, from[f + 4]!, from[f + 5]!) * this.takes(i);
      if (!rolls && carry > MAX_CARRY)
        for (let k = 3; k < 6; k++) from[f + k]! *= MAX_CARRY / carry;
    }
  }

  /** How long bone `i` has for this join (s). */
  private takes(i: number): number {
    if (this.quick[i]) return this.seconds / this.haste;
    return this.late[i] ? this.seconds * this.leisure : this.seconds;
  }

  private apply(): void {
    const { bones, from } = this;
    for (let i = 0; i < bones.length; i++) {
      // Two quintics: 1 to 0 from rest, and 0 to 0 leaving at speed 1; both end at rest.
      const seconds = this.takes(i);
      if (!(seconds > 0)) continue;
      const u = Math.min(1, Math.max(0, this.t / seconds));
      if (u >= 1) continue;
      const u3 = u * u * u;
      const even = this.even ? EVEN : this.late[i] && this.leisure > 1 ? LATE_EVEN : 0;
      const a = even
        ? 1 - u * (even + (1 - even) * u * (3 - 2 * u))
        : 1 - u3 * (10 - 15 * u + 6 * u * u);
      const c = seconds * (u - u3 * (6 - 8 * u + 3 * u * u));
      const b = bones[i]!;
      const f = i * STRIDE;
      if (this.broken && this.along[i]) {
        b.quaternion.premultiply(
          fromVector(from[f + 3]! * a, from[f + 4]! * a, from[f + 5]! * a, q),
        );
        fromVector(from[f]! * a, from[f + 1]! * a, from[f + 2]! * a, q);
      } else
        fromVector(
          from[f]! * a + from[f + 3]! * c,
          from[f + 1]! * a + from[f + 4]! * c,
          from[f + 2]! * a + from[f + 5]! * c,
          q,
        );
      b.quaternion.premultiply(q);
      b.position.x += from[f + 6]! * a + from[f + 9]! * c;
      b.position.y += from[f + 7]! * a + from[f + 10]! * c;
      b.position.z += from[f + 8]! * a + from[f + 11]! * c;
    }
  }

  private record(dt: number): void {
    const { bones, shown, speed } = this;
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i]!;
      const s = i * 7;
      const w = i * 6;
      if (this.known) {
        q.copy(b.quaternion).multiply(p.fromArray(shown as unknown as number[], s).conjugate());
        toVector(q, v);
        speed[w] = v[0] / dt;
        speed[w + 1] = v[1] / dt;
        speed[w + 2] = v[2] / dt;
        speed[w + 3] = (b.position.x - shown[s + 4]!) / dt;
        speed[w + 4] = (b.position.y - shown[s + 5]!) / dt;
        speed[w + 5] = (b.position.z - shown[s + 6]!) / dt;
      } else {
        speed.fill(0, w, w + 6);
      }
      b.quaternion.toArray(shown as unknown as number[], s);
      b.position.toArray(shown as unknown as number[], s + 4);
    }
    this.known = true;
  }

  private write(): void {
    const { bones, shown } = this;
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i]!;
      b.quaternion.fromArray(shown as unknown as number[], i * 7);
      b.position.fromArray(shown as unknown as number[], i * 7 + 4);
    }
  }
}
