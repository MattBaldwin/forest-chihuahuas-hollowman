/**
 * One who claws keeps head and chest off whom it strikes (#372). The sim holds two bodies a step
 * apart, but a swing is drawn stooping, and a tall one stoops a metre forward: into the player who
 * lunges at it, two heads in one. Here the back straightens by as much as that is too near. It moves
 * nobody, so it also holds for one that may not move, and for one that waits; the arm goes on to the
 * skin by itself (`claw-reach.ts`).
 *
 * On the skeleton, over all that poses it. Allocates nothing per frame.
 */
import { type Object3D, Vector3 } from 'three';
import type { Trunk } from './arm-stop';
import { aimBone } from './ik';

/** Half a head, half a trunk front to back, and the air between two of either (m, at a person's size). */
const HEAD = 0.13;
const CHEST = 0.16;
const AIR = 0.5;
/** Once its blow has gone through it stands up out of it, and leaves this much more (m). */
const AFTER = 0.2;
/** What they carry on their back takes this much more, from behind (m). */
const PACK = 0.22;
/** From a person's hips to their head (m). */
const PERSON = 0.66;
/** It straightens no further back over its hips than this (m, at a person's size). */
const UPRIGHT = 0.12;
/** How fast it goes, and comes again (1/s). */
const GOES = 14;
const GOES_AFTER = 4.5;
const COMES = 5;
/** Someone's hips further off than this are nobody it bends over (m). */
const NEAR = 2.6;

const hips = new Vector3();
const head = new Vector3();
const theirHips = new Vector3();
const theirHead = new Vector3();
const from = new Vector3();
const to = new Vector3();
const left = new Vector3();
const right = new Vector3();

/** How far `out` leads to their back (0..1): square to the line between their thighs. */
function behind({ legs }: Trunk, out: Vector3): number {
  if (!legs || legs.length < 2) return 0;
  left.setFromMatrixPosition(legs[0]![0].matrixWorld);
  left.sub(right.setFromMatrixPosition(legs[1]![0].matrixWorld)).setY(0).normalize();
  return Math.max(0, out.x * left.z - out.z * left.x);
}

export class StandsOff {
  private readonly own: Trunk;
  /** The lowest bone of its back over the hips. */
  private readonly back: Object3D | null;
  /** [0]: how far its head is drawn back (m), [1]: how fast. */
  private readonly by = new Float64Array(2);
  private air = AIR;
  /**
   * The way back off whom it stands off from (world, level). Its own: with nobody there any more it still
   * comes back along it. Shared by all of them, it was another's by then, and the head went 0.24 m in a
   * 30th of a second as the player fell (#393).
   */
  private readonly out = new Vector3();

  constructor(own: Trunk) {
    this.own = own;
    let back: Object3D | null = own.head;
    while (back?.parent && back.parent !== own.hips) back = back.parent;
    this.back = back?.parent ? back : null;
  }

  /** Lets go at once: the body goes on from where it was drawn with this in it. */
  drop(): void {
    this.by.fill(0);
  }

  /** `on`: it stands and fights; else it only comes back to its own pose. `after`: its blow is through. */
  update(
    dt: number,
    on: boolean,
    bodies: readonly { readonly trunk?: Trunk | null }[],
    after = false,
  ): void {
    const { by, back } = this;
    if (!back) return;
    this.air = after ? AIR + AFTER : AIR;
    const goal = on ? this.short(bodies) : 0;
    if (goal === 0 && by[0] === 0 && by[1] === 0) return;
    const rate = goal > by[0]! ? (after ? GOES_AFTER : GOES) : COMES;
    const off = by[0]! - goal;
    const pull = by[1]! + rate * off;
    const fade = Math.exp(-rate * dt);
    by[0] = goal + (off + pull * dt) * fade;
    by[1] = (by[1]! - rate * pull * dt) * fade;
    if (goal === 0 && Math.abs(by[0]) < 1e-4 && Math.abs(by[1]) < 1e-3) by[0] = by[1] = 0;
    if (by[0] === 0) return;
    this.own.head.getWorldPosition(head);
    back.getWorldPosition(from);
    aimBone(back, from, head, to.copy(head).addScaledVector(this.out, by[0]));
  }

  /** How far (m) the head has to go back, for the worst of them. Leaves the way in `out`. */
  private short(bodies: readonly { readonly trunk?: Trunk | null }[]): number {
    const { own, out } = this;
    own.hips.getWorldPosition(hips);
    own.head.getWorldPosition(head);
    let nearest = NEAR * NEAR;
    let whom: Trunk | null = null;
    for (let i = 0; i < bodies.length; i++) {
      const trunk = bodies[i]!.trunk;
      if (!trunk) continue;
      trunk.hips.getWorldPosition(theirHips);
      const d = (theirHips.x - hips.x) ** 2 + (theirHips.z - hips.z) ** 2;
      if (d >= nearest) continue;
      nearest = d;
      whom = trunk;
    }
    if (!whom) return 0;
    whom.hips.getWorldPosition(theirHips);
    whom.head.getWorldPosition(theirHead);
    out.copy(hips).sub(theirHips).setY(0).normalize();
    const size = Math.max(1, hips.distanceTo(head) / PERSON);
    // (Low down it bends over nobody: one knee-high claws at a leg.)
    if (head.y < theirHips.y) return 0;
    const pack = PACK * behind(whom, out);
    // (It ends under the neck: a head may come nearer over it.)
    let short = this.lacks(head, theirHead, HEAD * (size + 1) + this.air + pack / 2);
    from.copy(hips).lerp(head, 0.5);
    to.copy(theirHips).lerp(theirHead, 0.5);
    // (The chest goes back half as far as the head does.)
    short = Math.max(short, 2 * this.lacks(from, to, CHEST * (size + 1) + this.air + pack));
    const stoops = (hips.x - head.x) * out.x + (hips.z - head.z) * out.z;
    return Math.min(short, Math.max(0, stoops + UPRIGHT * size));
  }

  /** How far `a` has to go along `out` to be `room` from `b` over the ground. */
  private lacks(a: Vector3, b: Vector3, room: number): number {
    const { out } = this;
    const dx = a.x - b.x;
    const dz = a.z - b.z;
    const along = dx * out.x + dz * out.z;
    const aside = dx * out.z - dz * out.x;
    const left = room * room - aside * aside;
    return left <= 0 ? 0 : Math.max(0, Math.sqrt(left) - along);
  }
}
