/**
 * Claws that land are on the skin they hurt (#310). A swing is drawn for a weapon and for a body that
 * stands still: a bare hand passed a third of a metre from the wound, and further from one who ran.
 * Here the striking arm goes the rest of the way in time for the hit, and lets go with the blow.
 *
 * On the skeleton, over all that poses it. Allocates nothing per frame.
 */
import { type Object3D, Vector3 } from 'three';
import { type Arm, bringWrist, type Trunk } from './arm-stop';

/** From the middle of a person's trunk to a palm on its skin (m), and hips to head. */
const SKIN = 0.17;
const PERSON = 0.66;
/** The same for a leg (m): a creature whose hand is below the hips claws at the nearer one. */
const LEG = 0.09;
/** It lands no higher than this share of the way from the hips to the head. */
const HIGHEST = 0.85;
/** The phases of the swing it comes in over, and the one it lets go at. */
const COMES = [0.5, 0.98] as const;
const GOES = 1.2;
/** How fast it comes, at most, and goes (1/s). */
const RATE = 14;
const LETS_GO = 5;
/** With it on, the palm goes no faster than in the fastest blow (m/s, at a person's size). */
const FASTEST = 18;
/** An arm is never stretched further than this (m). */
const MOST = 0.7;
/** Someone's hips further off than this are not what it strikes (m). */
const NEAR = 2.2;

const palm = new Vector3();
const low = new Vector3();
const high = new Vector3();
const shoulder = new Vector3();
const by = new Vector3();
const to = new Vector3();
const p = new Vector3();

const smooth = (a: number, b: number, v: number): number => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

export class ClawReach {
  /** How much of it is on (0..1). */
  private readonly on = new Float64Array(1);
  /** What it last moved the palm by, whole (world): letting go, that fades, and follows no one. */
  private readonly moved = new Vector3();
  /** Where on the body it lands (world), while it is on. */
  readonly at = new Vector3();
  private readonly arm: Arm;
  /** The middle of the palm, in the hand's own frame. */
  private readonly palm: Vector3;

  private readonly root: Object3D;
  /** Where the palm was drawn last, in the root's frame. */
  private readonly was = new Vector3();

  /** `root`: the whole body, as the sim places it. */
  constructor(root: Object3D, arm: Arm, palmOfHand: Vector3) {
    this.root = root;
    this.arm = arm;
    this.palm = palmOfHand;
  }

  get active(): boolean {
    return this.on[0]! > 0;
  }

  /** `lands`: its blow is about to land, or has; `phase`: how far the swing is. */
  update(
    dt: number,
    lands: boolean,
    phase: number,
    bodies: readonly { readonly trunk?: Trunk | null }[],
  ): void {
    const { on } = this;
    const holds = lands && phase < GOES;
    const want = holds ? smooth(COMES[0], COMES[1], phase) : 0;
    on[0] = Math.max(on[0]! - LETS_GO * dt, Math.min(on[0]! + RATE * dt, want));
    if (on[0] < 1e-3) {
      this.seen();
      return;
    }
    const trunk = holds ? this.nearest(bodies) : null;
    if (trunk) this.look(trunk);
    this.bring(smooth(0, 1, on[0]), dt);
    this.seen();
  }

  private seen(): void {
    this.was.copy(this.palm).applyMatrix4(this.arm[2].matrixWorld);
    this.root.worldToLocal(this.was);
  }

  /** Where on that body the claws land (world), from where the palm is now. */
  private aimAt(trunk: Trunk): void {
    trunk.hips.getWorldPosition(low);
    trunk.head.getWorldPosition(high);
    let out = SKIN * Math.min(1.2, low.distanceTo(high) / PERSON);
    const u = (palm.y - low.y) / Math.max(1e-3, high.y - low.y);
    if (u < 0 && trunk.legs) {
      let least = Infinity;
      for (let i = 0; i < trunk.legs.length; i++) {
        const leg = trunk.legs[i]!;
        for (let k = 0; k < 2; k++) {
          leg[k]!.getWorldPosition(high);
          leg[k + 1]!.getWorldPosition(low);
          by.copy(low).sub(high);
          const along = by.dot(p.copy(shoulder).setY(palm.y).sub(high)) / (by.lengthSq() || 1);
          p.copy(high).addScaledVector(by, Math.min(1, Math.max(0, along)));
          const d = p.distanceToSquared(shoulder);
          if (d >= least) continue;
          least = d;
          to.copy(p);
        }
      }
      out = LEG;
    } else to.copy(low).lerp(high, Math.min(HIGHEST, Math.max(0, u)));
    // On the side it is on already, but never round the back of the body.
    by.set(palm.x - to.x, 0, palm.z - to.z);
    const far = by.length();
    const x = shoulder.x - to.x;
    const z = shoulder.z - to.z;
    if (far < 1e-3 || by.x * x + by.z * z < 0.3 * far * Math.hypot(x, z)) by.set(x, 0, z);
    to.addScaledVector(by, out / (by.length() || 1));
  }

  /** How far the palm has to go to land there. */
  private look(trunk: Trunk): void {
    this.arm[0].getWorldPosition(shoulder);
    palm.copy(this.palm).applyMatrix4(this.arm[2].matrixWorld);
    this.aimAt(trunk);
    this.at.copy(to);
    this.moved.copy(to).sub(palm);
    this.moved.multiplyScalar(Math.min(1, MOST / Math.max(1e-6, this.moved.length())));
  }

  private bring(share: number, dt: number): void {
    const hand = this.arm[2];
    to.copy(this.palm).applyMatrix4(hand.matrixWorld).addScaledVector(this.moved, share);
    by.copy(this.root.worldToLocal(to)).sub(this.was);
    const far = by.length();
    if (far > FASTEST * dt) to.copy(this.was).addScaledVector(by, (FASTEST * dt) / far);
    this.root.localToWorld(to);
    // The hand turns with the forearm, so the palm needs a second look.
    for (let i = 0; i < 2; i++) {
      palm.copy(this.palm).applyMatrix4(hand.matrixWorld);
      by.copy(to).sub(palm);
      hand.getWorldPosition(palm);
      bringWrist(this.arm, palm.add(by));
    }
  }

  private nearest(bodies: readonly { readonly trunk?: Trunk | null }[]): Trunk | null {
    this.arm[0].getWorldPosition(shoulder);
    let least = NEAR * NEAR;
    let found: Trunk | null = null;
    for (let k = 0; k < bodies.length; k++) {
      const trunk = bodies[k]!.trunk;
      if (!trunk) continue;
      trunk.hips.getWorldPosition(low);
      const d = (low.x - shoulder.x) ** 2 + (low.z - shoulder.z) ** 2;
      if (d >= least) continue;
      least = d;
      found = trunk;
    }
    return found;
  }
}
