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
/**
 * Each foot, first the one towards the dodge: when it lifts off, and when it is down again (s); how far it
 * still trails after it has left the ground (share of the body's speed then). The one that pushes off comes
 * after at once: trailing, both legs lay hidden under a body seen from behind, and it seemed to sit.
 */
const FEET = [
  { off: 0.035, down: 0.3, lift: 0.09, trails: 0.15 },
  { off: 0.06, down: 0.38, lift: 0.12, trails: -0.8 },
] as const;
/** The hips never sink further than this for a foot to reach (m), nor below this share of a leg. */
const DEEPEST = 0.3;
const LOWEST = 0.7;
/** A foot that pushes off comes along instead: they sink no more than this for it (m). */
const OFF_DEEPEST = 0.05;
/** Slower than this share of its mean pace, the world is in the way: the feet come down nearer. */
const UNHINDERED = 0.5;
/** Hips: pushing off, in flight, and taking the weight (m down). */
const PUSH = 0.06;
const FLY = 0.03;
const LAND = 0.17;
/**
 * The lean the way it goes, and against it as it brakes (rad); the hips' share. (At twice this, one who got
 * away backwards lay along the view of a camera that looks down from behind: head, back and knees one ball.)
 */
const LEAN = 0.38;
const LEAST_LEAN = 0.3;
/** Bent this far, a body still counts as upright (rad). */
const UPRIGHT = 0.15;
const BRAKE = 0.2;
const HIP_SHARE = 0.3;
const SPINE_SHARE = [0.25, 0.2, 0.15, -0.1, -0.2] as const;
/** The arms trail behind and open (rad), and are back on guard as the last foot comes down. */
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
  /** From the hips to the head as it set off, and so how much of its lean the body takes: less when
   * a blow has it bent that way already. */
  private readonly bent = new Vector3();
  private leans = 1;
  private readonly placed = [false, false];
  private readonly rootWas = new Vector3();
  private first: 0 | 1 = 0;
  private t = Number.POSITIVE_INFINITY;
  private weight = 0;
  /** The share of its way the world lets it go. */
  private clear = 1;
  private dodging = false;
  /** A blow broke it off. */
  private broken = false;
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
      // Struck out of it: the legs have the blow to answer to. Drawn on to its end, it held the feet
      // against the steps they reel with, and one went 0.28 m in a 30th of a second.
      if (input.action === 'STAGGER') this.broken = true;
      this.dodging = false;
      this.rootWas.copy(at);
      return;
    }
    const heading = input.heading ?? 0;
    const { speed } = input;
    if (!this.dodging) {
      this.t = 0;
      this.weight = 1;
      this.broken = false;
      this.armsFree = !swinging;
      this.rig.hips.updateWorldMatrix(true, true);
      this.bent.set(0, 1, 0);
      const top = this.spine[this.spine.length - 1];
      top?.getWorldPosition(this.bent).sub(this.rig.hips.getWorldPosition(want));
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
    const bent = Math.atan2(this.bent.dot(this.way), Math.max(0.05, this.bent.y));
    this.leans = Math.min(1, Math.max(LEAST_LEAN, 1 - Math.max(0, bent - UPRIGHT) / LEAN));
    this.first = l!.dot(this.way) >= r!.dot(this.way) ? 0 : 1;
  }

  /** Metres the sim has yet to carry the body, and its speed (m/s), at `t`. */
  private left(t: number): number {
    const { seconds, metres, travelled } = this.travel!;
    return Math.max(0, 1 - travelled((t * seconds) / TRAVEL)) * metres * this.clear;
  }
  private pace(t: number): number {
    return (this.left(t - 0.01) - this.left(t + 0.01)) / 0.02;
  }

  /** `free`: it stands, with nothing else for its legs to do. `real`: time that no hit-stop holds (s). */
  update(dt: number, free: boolean, real = dt): void {
    if (!this.active) return;
    const { travel } = this;
    if (!travel) return;
    this.t += (dt * TRAVEL) / travel.seconds;
    if (this.broken) this.weight = Math.max(0, this.weight - LET_GO * real);
    else if (!free && !this.dodging) this.weight = Math.max(0, this.weight - LET_GO * dt);
    if (!this.active) return;
    const { t, rig, way, weight } = this;
    rig.hips.updateWorldMatrix(true, true);
    for (let i = 0; i < 2; i++) rig.legs[i]![2].getWorldPosition(rig.goal(i));

    // Room for the hips to come down in: a duck, not a dive.
    const room = Math.max(0, rig.room(rig.legs[this.first]!, rig.goal(this.first), LOWEST));
    let down =
      PUSH * swell(t, 0, 0.09, 0.1, 0.19) +
      FLY * swell(t, 0.07, 0.16, 0.22, 0.32) +
      LAND * swell(t, 0.2, 0.36, 0.37, END);
    down = Math.min(down, room);
    const lean =
      (LEAN * this.leans * swell(t, 0, 0.11, 0.14, 0.32) -
        BRAKE * swell(t, 0.22, 0.36, 0.38, END)) *
      weight;
    // Up × way: the top goes the way it travels.
    axis.set(way.z, 0, -way.x);
    rig.moveHips(want.set(0, -down * weight, 0), 0);
    this.bend(rig.hips, axis, lean * HIP_SHARE);
    for (let i = 0; i < this.spine.length; i++)
      this.bend(this.spine[i]!, axis, lean * SPINE_SHARE[i]!);
    const loose = swell(t, 0, 0.12, 0.2, TRAVEL) * weight;
    ahead.set(0, 0, -1).applyQuaternion(this.root.getWorldQuaternion(turn));
    for (let i = 0; this.armsFree && i < this.arms.length; i++) {
      this.bend(this.arms[i]!, axis, TRAIL * loose);
      this.bend(this.arms[i]!, ahead, (i === 0 ? -OPEN : OPEN) * loose);
    }

    let sink = 0;
    for (let i = 0; i < 2; i++) {
      const { off, down: lands, lift, trails } = FEET[i === this.first ? 0 : 1];
      const to = rig.goal(i);
      const u = (t - off) / (lands - off);
      let deepest = DEEPEST;
      if (u <= 0) {
        want.copy(this.stood[i]!).setY(to.y);
        deepest = OFF_DEEPEST * ease(t / 0.1);
      } else if (u < 1) {
        // One curve, seen from the body: from where the foot was left standing, past the body, to
        // where the ground will be, moving with the ground as it meets it. The body's own travel
        // drives it, so it never waits and then snaps out.
        const u2 = u * u;
        const u3 = u2 * u;
        const gone = this.left(off) - this.left(t);
        want.copy(this.stood[i]!).sub(to).addScaledVector(way, gone);
        want.multiplyScalar(2 * u3 - 3 * u2 + 1).setY(0);
        want.addScaledVector(
          way,
          (3 * u2 - 2 * u3) * this.left(lands) -
            (lands - off) *
              ((u3 - 2 * u2 + u) * trails * this.pace(off) + (u3 - u2) * this.pace(lands)),
        );
        want.add(to);
        want.y += lift * swell(t, off, off + 0.12, lands - 0.12, lands);
        deepest = OFF_DEEPEST + (DEEPEST - OFF_DEEPEST) * ease((u - 0.45) / 0.45);
      } else {
        if (!this.placed[i]) {
          this.placed[i] = true;
          this.land[i]!.copy(to).addScaledVector(way, this.left(t));
        }
        // Once the body has arrived, whatever the world did to its way is made up in the rise.
        const home = ease((t - TRAVEL) / (RISE * 0.8));
        want.copy(to);
        want.x += (this.land[i]!.x - to.x) * (1 - home);
        want.z += (this.land[i]!.z - to.z) * (1 - home);
      }
      to.lerp(want, weight);
      sink = Math.max(sink, Math.min(deepest, rig.beyond(rig.legs[i]!, to)));
    }
    sink = Math.min(sink, room - down * weight);
    if (sink > 0) rig.moveHips(want.set(0, -sink, 0), 0);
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
