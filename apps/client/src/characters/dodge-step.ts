/**
 * A dodge as a spring off the ground (#310), whichever way it goes: the legs push off from where they
 * stand, the body leans the way it travels, the foot on that side comes down first and takes the
 * weight, and the body rises again. The rig's roll only ever went forwards, so a step back was
 * drawn feet first.
 *
 * It plays over the standing pose, on the skeleton alone, and allocates nothing.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import type { LegRig } from './leg-rig';
import type { LocomotionInput } from './locomotion';

/** How the sim carries a dodging body (`dodge-travel.ts`): given, so that this needs no sim. */
export interface DodgeTravel {
  readonly seconds: number;
  readonly metres: number;
  /** The share of the way that is behind it after `seconds`. */
  travelled(seconds: number): number;
}

/** The times below are for a dodge this long (s), and stretch with it; then it stands up again. */
const TRAVEL = 0.4;
const RISE = 0.18;
const END = TRAVEL + RISE;
/** Each foot, first the one towards the dodge: when it lifts off, and when it is down again (s). */
const FEET = [
  { off: 0.03, down: 0.28, ahead: 0.24, lift: 0.13 },
  { off: 0.06, down: 0.37, ahead: -0.2, lift: 0.17 },
] as const;
/** How long a foot takes to catch up with the body, and to settle on its place (s). */
const CATCH = 0.1;
const SETTLE = 0.09;
/** It is over its place this long before it is down on it (s). */
const OVER = 0.03;
/** The hips never sink further than this for a foot to reach (m). */
const DEEPEST = 0.3;
/** Slower than this share of its mean pace, the world is in the way: the feet come down nearer. */
const UNHINDERED = 0.5;
/** Hips: pushing off, in flight, and taking the weight (m down). */
const PUSH = 0.13;
const FLY = 0.07;
const LAND = 0.22;
/** The lean the way it goes, and against it as it brakes (rad); the hips' share. */
const LEAN = 0.62;
const BRAKE = 0.2;
const HIP_SHARE = 0.4;
const SPINE_SHARE = [0.25, 0.2, 0.15, -0.1, -0.2] as const;
/** The arms trail behind and open (rad). */
const TRAIL = 0.55;
const OPEN = 0.6;
/** How fast it lets go when the body has somewhere else to be (1/s). */
const LET_GO = 11;
/** The way it goes may still be learnt this long (s): a remote body's speed comes a moment late. */
const LEARN = 0.07;
/** Slower than this (m/s) says nothing about the way. */
const MOVING = 1;

const want = new Vector3();
const here = new Vector3();
const ahead = new Vector3();
const axis = new Vector3();
const turn = new Quaternion();
const parent = new Quaternion();
const world = new Quaternion();

const ease = (u: number): number => {
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
};
/** Up from `a` to `b`, down again from `c` to `d`. */
const swell = (t: number, a: number, b: number, c: number, d: number): number =>
  ease((t - a) / (b - a)) * (1 - ease((t - c) / (d - c)));

export class DodgeStep {
  private readonly root: Object3D;
  private readonly rig: LegRig;
  private readonly spine: readonly Object3D[];
  private readonly arms: readonly Object3D[];
  private readonly way = new Vector3();
  private readonly stood = [new Vector3(), new Vector3()] as const;
  private readonly land = [new Vector3(), new Vector3()] as const;
  private readonly placed = [false, false];
  private readonly rootWas = new Vector3();
  private first: 0 | 1 = 0;
  private t = Number.POSITIVE_INFINITY;
  private weight = 0;
  /** The share of its way the world lets it go. */
  private clear = 1;
  private dodging = false;
  /** Its arms are free to trail and open. */
  private armsFree = true;
  /** Absent: it does not know where a dodge will end, and draws none. */
  travel: DodgeTravel | null = null;

  /** `arms`: left and right upper arm. */
  constructor(root: Object3D, rig: LegRig, spine: readonly Object3D[], arms: readonly Object3D[]) {
    this.root = root;
    this.rig = rig;
    this.spine = spine;
    this.arms = arms;
  }

  get active(): boolean {
    return this.t < END && this.weight > 0.01;
  }

  /** How much of the legs is this (0..1). */
  get share(): number {
    return this.active ? this.weight : 0;
  }

  /**
   * Once a frame, before anything poses the bones: they still hold the last frame's pose, so a
   * dodge sets off from where the feet were shown. `swinging`: it breaks a swing off, and the arms
   * have enough to do coming down from it (trailing as well, they went round over the head).
   */
  watch(input: LocomotionInput, swinging = false): void {
    const dodging = input.action === 'DODGE';
    const at = this.root.getWorldPosition(here);
    const { travel } = this;
    if (!dodging || !travel) {
      this.dodging = false;
      this.rootWas.copy(at);
      return;
    }
    const heading = input.heading ?? 0;
    const { speed } = input;
    if (!this.dodging) {
      this.t = 0;
      this.weight = 1;
      this.armsFree = !swinging;
      this.rig.hips.updateWorldMatrix(true, true);
      for (let i = 0; i < 2; i++) {
        this.placed[i] = false;
        this.rig.legs[i]![2].getWorldPosition(this.stood[i]!).sub(at).add(this.rootWas);
      }
      this.aim(speed > MOVING ? heading : Math.PI);
    } else if (this.t < LEARN && speed > MOVING) this.aim(heading);
    this.clear = Math.min(1, speed / ((UNHINDERED * travel.metres) / travel.seconds));
    this.dodging = true;
    this.rootWas.copy(at);
  }

  private aim(heading: number): void {
    this.way.set(-Math.sin(heading), 0, -Math.cos(heading));
    this.way.applyQuaternion(this.root.getWorldQuaternion(turn));
    const [l, r] = this.stood;
    this.first = l!.dot(this.way) >= r!.dot(this.way) ? 0 : 1;
  }

  /** `free`: it stands, with nothing else for its legs to do. */
  update(dt: number, free: boolean): void {
    if (!this.active) return;
    const { travel } = this;
    if (!travel) return;
    this.t += (dt * TRAVEL) / travel.seconds;
    if (!free && !this.dodging) this.weight = Math.max(0, this.weight - LET_GO * dt);
    if (!this.active) return;
    const { t, rig, way, weight } = this;
    rig.hips.updateWorldMatrix(true, true);
    for (let i = 0; i < 2; i++) rig.legs[i]![2].getWorldPosition(rig.goal(i));

    const down =
      PUSH * swell(t, 0, 0.05, 0.07, 0.16) +
      FLY * swell(t, 0.07, 0.16, 0.22, 0.32) +
      LAND * swell(t, 0.2, 0.36, 0.37, END);
    const lean =
      (LEAN * swell(t, 0, 0.09, 0.14, 0.32) - BRAKE * swell(t, 0.22, 0.36, 0.38, END)) * weight;
    // Up × way: the top goes the way it travels.
    axis.set(way.z, 0, -way.x);
    rig.moveHips(want.set(0, -down * weight, 0), 0);
    this.bend(rig.hips, axis, lean * HIP_SHARE);
    for (let i = 0; i < this.spine.length; i++)
      this.bend(this.spine[i]!, axis, lean * SPINE_SHARE[i]!);
    const loose = swell(t, 0, 0.12, 0.24, END - 0.04) * weight;
    ahead.set(0, 0, -1).applyQuaternion(this.root.getWorldQuaternion(turn));
    for (let i = 0; this.armsFree && i < this.arms.length; i++) {
      this.bend(this.arms[i]!, axis, TRAIL * loose);
      this.bend(this.arms[i]!, ahead, (i === 0 ? -OPEN : OPEN) * loose);
    }

    // Where the sim will have put the body when it is done.
    const left =
      Math.max(0, 1 - travel.travelled((t * travel.seconds) / TRAVEL)) * travel.metres * this.clear;
    let sink = 0;
    for (let i = 0; i < 2; i++) {
      const foot = FEET[i === this.first ? 0 : 1];
      const to = rig.goal(i);
      const from = this.stood[i]!;
      if (t >= foot.down - SETTLE && !this.placed[i]) {
        this.placed[i] = true;
        this.land[i]!.copy(to).addScaledVector(way, left);
      }
      // With the body, reaching ahead of it or trailing behind.
      const out = swell(t, foot.off, foot.off + 0.12, foot.down - 0.12, foot.down);
      want.copy(to).addScaledVector(way, foot.ahead * out);
      const caught = ease((t - foot.off) / CATCH);
      want.x += (from.x - want.x) * (1 - caught);
      want.z += (from.z - want.z) * (1 - caught);
      if (this.placed[i]) {
        const settled = ease((t - foot.down + SETTLE) / (SETTLE - OVER));
        // Once the body has arrived, whatever the world did to its way is made up in the rise.
        const home = ease((t - TRAVEL) / (RISE * 0.8));
        want.x += (this.land[i]!.x + (to.x - this.land[i]!.x) * home - want.x) * settled;
        want.z += (this.land[i]!.z + (to.z - this.land[i]!.z) * home - want.z) * settled;
      }
      want.y += foot.lift * out;
      to.lerp(want, weight);
      sink = Math.max(sink, rig.beyond(rig.legs[i]!, to));
    }
    if (sink > 0) rig.moveHips(want.set(0, -Math.min(DEEPEST, sink), 0), 0);
    for (let i = 0; i < 2; i++) rig.reach(rig.legs[i]!, rig.goal(i));
  }

  /** Turn `bone` about a world axis. */
  private bend(bone: Object3D, about: Vector3, angle: number): void {
    if (!bone.parent) return;
    bone.parent.getWorldQuaternion(parent);
    world.copy(parent).conjugate();
    turn.setFromAxisAngle(about, angle);
    bone.quaternion.premultiply(parent).premultiply(turn).premultiply(world);
    bone.updateMatrixWorld(true);
  }
}
