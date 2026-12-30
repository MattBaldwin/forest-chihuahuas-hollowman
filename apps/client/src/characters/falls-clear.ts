/**
 * One struck down at arm's length lands clear of whoever stands there (#310). The fall goes over
 * forward, and they fight a step apart: it came down through the legs of the one who struck it.
 * The last blow carries it back instead, as far as it takes, while its knees give.
 *
 * In the drawing alone: the sim's body lies where it fell. Allocates nothing per frame.
 */
import { type Object3D, Vector3 } from 'three';
import type { Trunk } from './arm-stop';

/** From the hips and the ankles of one who stands to the middle of a lying body's trunk or legs (m). */
const CLEAR = 0.55;
const CLEAR_OF_FEET = 0.42;
/** No blow carries it further than this (m), nor faster (m/s). */
const FURTHEST = 0.95;
const FASTEST = 2;
/** How quickly it gets going, and comes to rest (1/s). */
const RATE = 9;
/** It slides only while it goes down (s): somebody who walks up to it later may stand over it. */
const GOES_DOWN = 1.3;
/** Someone who stands has their head this far over their hips (m). */
const STANDS = 0.4;

const them = new Vector3();
const theirHead = new Vector3();
const from = new Vector3();
const to = new Vector3();
const world = new Vector3();

/** How far (px, pz) is from the line between `from` and `to`, seen from above. */
function besides(px: number, pz: number): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const long = dx * dx + dz * dz;
  const t =
    long < 1e-6 ? 0 : Math.min(1, Math.max(0, ((px - from.x) * dx + (pz - from.z) * dz) / long));
  return Math.hypot(px - from.x - dx * t, pz - from.z - dz * t);
}

export class FallsClear {
  private readonly own: Trunk;
  private time = -1;
  /** How far it has slid (m), and how fast it goes. */
  private by = 0;
  private speed = 0;
  /** The way it goes (world). */
  private readonly out = new Vector3();

  constructor(own: Trunk) {
    this.own = own;
  }

  /** `down`: it falls or lies. Moves `model`, over all that has posed it, from side to side only. */
  update(
    dt: number,
    down: boolean,
    model: Object3D,
    bodies: readonly { readonly trunk?: Trunk | null }[],
  ): void {
    if (!down) {
      if (this.time >= 0) model.position.x = model.position.z = 0;
      this.time = -1;
      this.by = this.speed = 0;
      return;
    }
    if (this.time < 0) {
      this.time = 0;
      this.away(bodies);
    }
    this.time += dt;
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
