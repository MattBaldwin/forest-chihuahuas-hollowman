import { type Object3D, Quaternion, Vector3 } from 'three';
import type { Footprint } from '../engine/contact-shadows';
import type { GroundAt } from './ground-contact';

/**
 * The contact shadow of a body that lies (#372). It is drawn between the feet; under one struck
 * down that left it beside the body, which looked as if it hovered. As the body goes over, the
 * shadow moves under the hips and grows as long as it lies. On its knees too: between the feet it lay
 * behind the body, and one who knelt hung in the air.
 */

/** The head this far above the hips (m, a grown body): upright, and lying. */
const UPRIGHT = 0.6;
const FLAT = 0.12;
/** The hips this high over the ground (m, a grown body): as it stands, and on its knees. */
const STANDS = 0.85;
const KNEELS = 0.6;
/** How fast it follows the pose (1/s). */
const RATE = 14;
/** A lying body's shade: how much longer than wide. */
const LONG = 2;
/**
 * ... and how much of the darkness under two boots there is under it: that wide, on grass, as dark as
 * under a boot it was a hole in the meadow (#310).
 */
const DARK = 0.7;

/** The tip of what is held lies this far over the ground (m). */
const TIP = 0.04;

const fist = new Vector3();
const tip = new Vector3();
const axis = new Vector3();
const turn = new Quaternion();
const parent = new Quaternion();
const hips = new Vector3();
const head = new Vector3();

/** What the hand holds: a point of it, from the fist (0) to its tip (1). */
interface Held {
  weaponAt(along: number, out: Vector3): boolean;
}

/** How steeply something `long` points that rises by `rise`. */
const lift = (rise: number, long: number) => Math.asin(Math.min(1, Math.max(-1, rise / long)));

export class Lies {
  /** How far it lies: 0 upright .. 1. */
  share = 0;
  /** How far it is on its knees or lower: 0 standing .. 1. */
  private kneels = 0;
  private readonly hips: Object3D;
  private readonly head: Object3D;

  constructor(hipsBone: Object3D, headBone: Object3D) {
    this.hips = hipsBone;
    this.head = headBone;
  }

  /** `down`: it falls or lies; `size`: how tall it is drawn, a person being 1. */
  update(down: boolean, size: number, groundAt: GroundAt, dt: number): void {
    if (!down && this.share === 0 && this.kneels === 0) return;
    hips.setFromMatrixPosition(this.hips.matrixWorld);
    head.setFromMatrixPosition(this.head.matrixWorld);
    const u = Math.min(1, Math.max(0, ((head.y - hips.y) / size - FLAT) / (UPRIGHT - FLAT)));
    const to = down ? 1 - u * u * (3 - 2 * u) : 0;
    this.share += (to - this.share) * (1 - Math.exp(-RATE * dt));
    const under = groundAt?.(hips.x, hips.z) ?? 0;
    const ground = Number.isFinite(under) ? under : hips.y - STANDS * size;
    const low = Math.min(1, Math.max(0, (STANDS - (hips.y - ground) / size) / (STANDS - KNEELS)));
    this.kneels += ((down ? low : 0) - this.kneels) * (1 - Math.exp(-RATE * dt));
    if (!down && this.share < 0.002 && this.kneels < 0.002) this.share = this.kneels = 0;
  }

  /** How dark its shade is, against the one between its feet. */
  get dark(): number {
    return 1 + (DARK - 1) * this.share;
  }

  /** The shade under it, from the one between its feet. */
  footprint(groundAt: GroundAt, out: Footprint): void {
    const w = this.share;
    const under = Math.max(w, this.kneels);
    if (under === 0) return;
    hips.setFromMatrixPosition(this.hips.matrixWorld);
    head.setFromMatrixPosition(this.head.matrixWorld);
    // Out of a wide stance it is long already, from foot to foot: from that way it turns into this.
    const [ax, az] = [out.alongX ?? 0, out.alongZ ?? 0];
    const [bx, bz] = [head.x - hips.x, head.z - hips.z];
    const a = (((out.long ?? 1) - 1) * (1 - under)) / Math.max(1e-6, Math.sqrt(ax * ax + az * az));
    const b = ((LONG - 1) * w) / Math.max(1e-6, Math.sqrt(bx * bx + bz * bz));
    const same = ax * bx + az * bz < 0 ? -a : a;
    out.alongX = ax * same + bx * b;
    out.alongZ = az * same + bz * b;
    out.long = 1 + Math.sqrt(out.alongX * out.alongX + out.alongZ * out.alongZ);
    out.x += (hips.x - out.x) * under;
    out.z += (hips.z - out.z) * under;
    if (groundAt) out.ground = groundAt(out.x, out.z);
    out.height *= 1 - w;
  }

  /**
   * What the hand still holds comes down with it: the wrist gives until the tip is on the ground.
   */
  layDown(hand: Object3D, held: Held, groundAt: GroundAt): void {
    if (this.share === 0 || !groundAt) return;
    // It turns about the wrist, which moves the fist a little: the second time makes up for that.
    this.give(hand, held, groundAt);
    this.give(hand, held, groundAt);
  }

  private give(hand: Object3D, held: Held, groundAt: NonNullable<GroundAt>): void {
    if (!held.weaponAt(0, fist) || !held.weaponAt(1, tip)) return;
    const ground = groundAt(tip.x, tip.z);
    if (!Number.isFinite(ground)) return;
    const long = tip.distanceTo(fist);
    const by = (lift(ground + TIP - fist.y, long) - lift(tip.y - fist.y, long)) * this.share;
    // Level, and square to the way it points: round it, a positive turn is up.
    axis.set(fist.z - tip.z, 0, tip.x - fist.x);
    if (axis.lengthSq() < 1e-6) return;
    turn.setFromAxisAngle(axis.normalize(), by);
    // The same turn in the forearm's terms.
    hand.parent!.getWorldQuaternion(parent);
    turn.multiply(parent).premultiply(parent.conjugate());
    hand.quaternion.premultiply(turn);
    hand.updateMatrixWorld(true);
  }
}
