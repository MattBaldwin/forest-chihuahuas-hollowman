/**
 * One struck down goes the way the last blow went, and lands clear of whoever stands there (#310).
 * Struck from the front it goes over backwards (`fall-clip.ts`), turned so that it lies along the
 * blow; from behind it goes over forward. Where that is not far enough, the blow carries it on.
 *
 * In the drawing alone: the sim's body lies where it fell. Allocates nothing per frame.
 */
import { GOES_OVER } from './fall-clip';
import { type Object3D, Quaternion, Vector3 } from 'three';
import type { Trunk } from './arm-stop';

/** From the hips and the ankles of one who stands to the middle of a lying body's trunk or legs (m). */
const CLEAR = 0.85;
const CLEAR_OF_FEET = 0.75;
/** No blow carries it further than this (m), nor faster (m/s). */
const FURTHEST = 1.1;
const FASTEST = 2;
/** How quickly it gets going, and comes to rest (1/s). */
const RATE = 9;
/** The last blow is the one that felled it if it is no older than this (s). */
const FELLED_BY = 1;
/** From the front: the blow goes no more than this off straight back (as its cosine, 100 degrees). */
const FROM_THE_FRONT = -0.17;
/**
 * It turns into the way of the blow no further than this (rad), and in so long (s): while
 * its first foot is in the air. (Any longer and the foot it stands on is dragged round with it: 0.4 hid in
 * the pause of the hit as long as that held it.)
 */
const TURNS_MOST = 0.5;
const TURNS_IN = 0.15;
/**
 * One bent double goes on down the way it leans, or if it stands over its own feet the way the blow goes;
 * no further off that than this (rad), or it falls on whoever struck it.
 */
const OFF_THE_BLOW = 1.2;
const LEANS = 0.15;
/**
 * ... nor further than this off straight away from the nearest who stands (rad). The blow known last may be
 * the one before, from the side: off that they fell a metre towards whoever struck them, and past them.
 */
const OFF_THEM = 1;
/** One whose head is this far ahead of their hips (m) is bent over; else, however low, they only stand low. */
const BENT_OVER = 0.25;
/** It slides only while it goes down (s): somebody who walks up to it later may stand over it. */
const GOES_DOWN = 1.3;
/** Someone who stands has their head this far over their hips (m). */
const STANDS = 0.4;

const them = new Vector3();
const theirHead = new Vector3();
const from = new Vector3();
const to = new Vector3();
const world = new Vector3();
const back = new Vector3();
const way = new Vector3();
const UP = new Vector3(0, 1, 0);
const turn = new Quaternion();
const own = new Quaternion();
const held = new Quaternion();
const unheld = new Quaternion();

/** How far (px, pz) is from the line between `from` and `to`, seen from above. */
function besides(px: number, pz: number): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const long = dx * dx + dz * dz;
  const t =
    long < 1e-6 ? 0 : Math.min(1, Math.max(0, ((px - from.x) * dx + (pz - from.z) * dz) / long));
  return Math.hypot(px - from.x - dx * t, pz - from.z - dz * t);
}

/** Turns `v` (level) towards `goal`, by no more than `most` (rad). */
function within(v: Vector3, goal: Vector3, most: number): void {
  const off = Math.atan2(v.z * goal.x - v.x * goal.z, v.x * goal.x + v.z * goal.z);
  v.applyAxisAngle(UP, Math.max(-most, Math.min(most, off)));
}

export class FallsClear {
  private readonly own: Trunk;
  private time = -1;
  /** How far it has slid (m), and how fast it goes. */
  private by = 0;
  private speed = 0;
  /** The way it goes (world). */
  private readonly out = new Vector3();
  /** The way of the last blow, and how long ago that was (s). */
  private readonly blow = new Vector3();
  private since = Number.POSITIVE_INFINITY;
  /** How far it turns about where it stood, to lie along the blow (rad). */
  private turns = 0;
  private turnsIn = TURNS_IN;
  /** The way the model looks in its root as it stands (rad). */
  private faces = 0;

  constructor(own: Trunk) {
    this.own = own;
  }

  /** A blow landed, on its way along world (x, z). */
  struck(x: number, z: number): void {
    const n = Math.hypot(x, z);
    if (n < 1e-6) return;
    this.blow.set(x / n, 0, z / n);
    this.since = 0;
  }

  /** How high its head is, as it was drawn last, by the model's own measure (m). */
  headOf(model: Object3D): number {
    return model.worldToLocal(this.own.head.getWorldPosition(world)).y;
  }

  /** Whether it is bent over forward, as it was drawn last. */
  isBentOver(root: Object3D): boolean {
    this.own.hips.getWorldPosition(from);
    this.own.head.getWorldPosition(to).sub(from);
    // (Characters look down their own −z.)
    return -to.dot(root.getWorldDirection(back)) > BENT_OVER;
  }

  /**
   * It is struck down now: whether it goes over backwards. Settles which way it goes. `bent`: it was bent
   * double, and goes on down from there, over its knees and to the side the blow goes.
   */
  fallsBack(
    root: Object3D,
    bodies?: readonly { readonly trunk?: Trunk | null }[],
    bent = false,
  ): boolean {
    if (this.since < FELLED_BY) this.out.copy(this.blow);
    else if (bodies) this.away(bodies);
    this.settled = true;
    this.turns = 0;
    this.turnsIn = TURNS_IN;
    if (this.out.lengthSq() === 0) return false;
    // (Characters look down their own −z: straight back is +z.)
    root.getWorldDirection(back);
    const along = back.x * this.out.x + back.z * this.out.z;
    if (bent) {
      this.own.hips.getWorldPosition(from);
      this.own.head.getWorldPosition(to).sub(from).setY(0);
      if (to.length() >= LEANS) within(this.out, to, OFF_THE_BLOW);
      if (bodies) {
        way.copy(this.out);
        this.away(bodies);
        if (this.out.lengthSq() > 0) within(this.out, way, OFF_THEM);
        else this.out.copy(way);
      }
      // (The fall goes to the right of straight ahead; it is turned to where this goes, all at once: see `seenFrom`.)
      this.turns =
        GOES_OVER -
        Math.atan2(
          back.z * this.out.x - back.x * this.out.z,
          -(back.x * this.out.x + back.z * this.out.z),
        );
      this.turnsIn = 0;
      return false;
    }
    if (along < FROM_THE_FRONT) return false;
    const off = Math.atan2(back.z * this.out.x - back.x * this.out.z, along);
    this.turns = Math.max(-TURNS_MOST, Math.min(TURNS_MOST, off));
    return true;
  }
  private settled = false;

  /**
   * Turns the model to where it falls, and the body in it back: it is seen as it was, and its fall is joined
   * from there. (Turned at the end of that picture, what holds a body's pace had it whirled round for one.)
   */
  seenFrom(model: Object3D): void {
    this.faces = model.rotation.y;
    this.turned = true;
    if (this.turns === 0) return;
    turn.setFromAxisAngle(UP, -this.turns);
    model.updateWorldMatrix(true, true);
    const beside = this.own.hips.parent!;
    for (let i = 0; i < beside.children.length; i++) {
      const bone = beside.children[i]!;
      model.worldToLocal(bone.getWorldPosition(world)).applyQuaternion(turn);
      // (In the model's own terms, then back in the parent's.)
      model.getWorldQuaternion(held);
      bone
        .getWorldQuaternion(own)
        .premultiply(unheld.copy(held).invert())
        .premultiply(turn)
        .premultiply(held);
      bone.position.copy(beside.worldToLocal(model.localToWorld(world)));
      bone.quaternion.copy(beside.getWorldQuaternion(held).invert().multiply(own));
    }
    model.rotation.y = this.faces + this.turns;
    model.updateWorldMatrix(false, true);
  }
  private turned = false;

  /** `down`: it falls or lies. Moves `model`, over all that has posed it, from side to side only. */
  update(
    dt: number,
    down: boolean,
    model: Object3D,
    bodies: readonly { readonly trunk?: Trunk | null }[],
  ): void {
    if (!down) {
      if (this.time >= 0) {
        model.position.x = model.position.z = 0;
        model.rotation.y = this.faces;
      }
      this.since += dt;
      this.settled = this.turned = false;
      this.time = -1;
      this.by = this.speed = 0;
      return;
    }
    if (this.time < 0) {
      this.time = 0;
      if (!this.turned) this.faces = model.rotation.y;
      if (!this.settled) this.away(bodies);
    }
    this.time += dt;
    if (this.turns !== 0) {
      const u = this.turnsIn > 0 ? Math.min(1, this.time / this.turnsIn) : 1;
      model.rotation.y = this.faces + this.turns * u * u * (3 - 2 * u);
      model.updateMatrixWorld(true);
    }
    if (this.time < GOES_DOWN && this.out.lengthSq() > 0) {
      const goal = Math.min(FURTHEST, this.by + this.short(bodies));
      // (It never comes back: with nobody near any more it lies where it has got to.)
      const pull = RATE * RATE * (goal - this.by) - 2 * RATE * this.speed;
      this.speed = Math.min(FASTEST, Math.max(0, this.speed + pull * dt));
      this.by = Math.min(FURTHEST, this.by + this.speed * dt);
    }
    if (this.by === 0) return;
    // The way it goes is the world's; the model stands in its root's terms.
    const root = model.parent!;
    root.getWorldPosition(world).addScaledVector(this.out, this.by);
    root.worldToLocal(world);
    model.position.x = world.x;
    model.position.z = world.z;
    model.updateMatrixWorld(true);
  }

  /** The way off the nearest one who stands. */
  private away(bodies: readonly { readonly trunk?: Trunk | null }[]): void {
    this.out.set(0, 0, 0);
    this.own.hips.getWorldPosition(from);
    let nearest = 2;
    for (let i = 0; i < bodies.length; i++) {
      const trunk = bodies[i]!.trunk;
      if (!trunk || trunk === this.own) continue;
      trunk.hips.getWorldPosition(them);
      const d = Math.hypot(from.x - them.x, from.z - them.z);
      if (d >= nearest || d < 1e-3) continue;
      nearest = d;
      this.out.set((from.x - them.x) / d, 0, (from.z - them.z) / d);
    }
  }

  /** How much too near (m) it lies to those who stand. */
  private short(bodies: readonly { readonly trunk?: Trunk | null }[]): number {
    const { own } = this;
    let worst = 0;
    for (let i = 0; i < bodies.length; i++) {
      const trunk = bodies[i]!.trunk;
      if (!trunk || trunk === own) continue;
      trunk.hips.getWorldPosition(them);
      trunk.head.getWorldPosition(theirHead);
      if (theirHead.y - them.y < STANDS) continue;
      worst = Math.max(worst, CLEAR - this.nearest());
      for (let k = 0; trunk.legs && k < trunk.legs.length; k++) {
        trunk.legs[k]![2].getWorldPosition(them);
        worst = Math.max(worst, CLEAR_OF_FEET - this.nearest());
      }
    }
    return worst;
  }

  /** How near (m) its trunk or a leg of its lies to `them`, seen from above. */
  private nearest(): number {
    const { own } = this;
    own.hips.getWorldPosition(from);
    own.head.getWorldPosition(to);
    let d = besides(them.x, them.z);
    for (let k = 0; own.legs && k < own.legs.length; k++) {
      own.legs[k]![2].getWorldPosition(to);
      d = Math.min(d, besides(them.x, them.z));
    }
    return d;
  }
}
