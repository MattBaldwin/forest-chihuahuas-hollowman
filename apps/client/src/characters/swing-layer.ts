/**
 * Plays authored swings (`swing.ts`) on a body, on the sim's clock (#310).
 *
 * The sim owns when an attack winds up, strikes and recovers; this only draws it. The drawn time
 * follows the sim's: a swing shown a moment early (from the tap, before the tick that starts it)
 * runs a little slow until the strike, where the two meet exactly; one held by a hit pause runs a
 * little fast until it has caught up. The upper body always plays the swing. The legs play it
 * while standing, and keep walking while moving, with the waist turned so the weapon still
 * travels the path the sim sweeps.
 */
import { damp } from '@fch/shared';
import { type Object3D, Quaternion, Vector3 } from 'three';
import { phaseSeconds, type SwingClip } from './swing';

/** An attack to draw: its phases (s), and how far in it is, by the sim. */
export interface SwingDrive {
  motion: string;
  windup: number;
  active: number;
  recovery: number;
  elapsed: number;
  /** Tells one attack from the next of the same motion. */
  id: number;
  /** Drawn from the tap; the sim has not started it yet. */
  early: boolean;
}

/** Slower than this the legs belong to the swing, faster than `MOVING` to the walk (m/s). */
const STANDING = 0.25;
const MOVING = 0.8;
const LEGS_RATE = 14;
/** How fast the drawn time may run while it meets the sim's. */
const CATCH_UP = 1.6;
const WAIT = 0.4;
/** A remote swing plays on this long (s) with no sign of it in the snapshots yet. */
const UNSEEN_GRACE = 0.15;
/**
 * An early swing draws back this far into its wind-up and waits there for the sim (a finger still
 * resting on the button); one whose press goes nowhere is dropped after `EARLY_GRACE` s.
 */
const EARLY_REACH = 0.55;
const EARLY_GRACE = 0.06;
/** The most a local swing is held back to meet the authority's hits (s). */
const MAX_LAG = 0.12;
/** How long joins take (s): into a swing, out of one, and into the walk or idle. */
export const JOIN = { swing: 0.12, action: 0.12, locomotion: 0.24 } as const;

const q = new Quaternion();
const hipsNow = new Quaternion();
const hipsSwing = new Quaternion();
const next = new Quaternion();
const v = new Vector3();

/** Bone `i` between its pose in this row and the next (`n` bones to a row). */
function sample(quats: Float32Array, i: number, n: number, u: number, out: Quaternion): Quaternion {
  return out.fromArray(quats, i * 4).slerp(next.fromArray(quats, (i + n) * 4), u);
}

interface BoundClip {
  readonly clip: SwingClip;
  readonly bones: readonly Object3D[];
  /** Per bone: the legs' (left to the walk while moving). */
  readonly lower: readonly boolean[];
  readonly hips: number;
  readonly waist: number;
  readonly moved: readonly Object3D[];
}

export class SwingLayer {
  private readonly clips = new Map<string, BoundClip>();
  private clip: BoundClip | null = null;
  private id = Number.NaN;
  private early = false;
  private windup = 0;
  private active = 0;
  private recovery = 0;
  /** Drawn time, and the sim's, since the attack began (s). */
  private time = 0;
  private sim = 0;
  /**
   * How long after the local sim the authority's answer arrives (s), measured on each swing. The
   * wind-up stretches by it, so the weapon meets the target on the frame the hit lands.
   */
  private lag = 0;
  /** The swing is over and the body is settling. */
  private settling = false;
  private legs = 1;
  /** A remote attack announced by its event, not yet taken up. */
  private announced: SwingDrive | null = null;
  private unseen = 0;

  constructor(
    find: (name: string) => Object3D | undefined,
    clips: Readonly<Record<string, SwingClip>>,
    lowerBody: readonly string[],
    names: { hips: string; waist: string },
  ) {
    for (const clip of Object.values(clips)) {
      const bones = clip.bones.map((n) => find(n));
      const moved = clip.moved.map((n) => find(n));
      if (bones.includes(undefined) || moved.includes(undefined)) continue;
      this.clips.set(clip.name, {
        clip,
        bones: bones as Object3D[],
        lower: clip.bones.map((n) => lowerBody.includes(n)),
        hips: clip.bones.indexOf(names.hips),
        waist: clip.bones.indexOf(names.waist),
        moved: moved as Object3D[],
      });
    }
  }

  has(motion: string | undefined): boolean {
    return motion !== undefined && this.clips.has(motion);
  }

  get playing(): boolean {
    return this.clip !== null;
  }

  /** The share of the legs that play the swing (0 while nothing plays). */
  get legWeight(): number {
    return this.clip ? this.legs : 0;
  }

  /** The motion playing, its drawn phase (0..4) and the sim's (tests, the debug probe). */
  get state(): { motion: string; phase: number; simPhase: number } | null {
    if (!this.clip) return null;
    return {
      motion: this.clip.clip.name,
      phase: this.settling ? 3 : this.phase(this.time),
      simPhase: this.phase(this.sim),
    };
  }

  /** The authority's word that the local swing playing began: tells how far behind it is. */
  confirm(): void {
    if (this.clip && !this.early && !this.settling && this.sim < this.windup + this.active)
      this.lag = Math.min(MAX_LAG, this.sim);
  }

  /** A remote fighter's attack began (`ATTACK_STARTED`). */
  announce(drive: SwingDrive): void {
    this.announced = drive;
  }

  /**
   * Take this frame's attack (null: none; undefined: a remote fighter, whose attacks are
   * announced). `dt` is the body's time (0 in a hit pause), `real` the world's. Returns how long
   * the join to the new animation should take, or 0 when nothing changed.
   */
  update(
    drive: SwingDrive | null | undefined,
    attacking: boolean,
    otherAction: boolean,
    speed: number,
    dt: number,
    real: number,
  ): number {
    let join = 0;
    if (drive === undefined) {
      if (this.announced) {
        this.begin(this.announced);
        this.announced = null;
        join = JOIN.swing;
      } else if (this.clip && !this.settling) {
        this.sim += real;
        this.unseen = attacking ? 0 : this.unseen + real;
        if (this.unseen > UNSEEN_GRACE && this.sim < this.length) this.settling = true;
      }
    } else if (drive && this.clips.has(drive.motion)) {
      const same = this.clip !== null && !this.settling && this.motionIs(drive.motion);
      if (same && (drive.id === this.id || (this.early && !drive.early))) {
        this.id = drive.id;
        this.early = drive.early;
        this.sim = drive.elapsed;
        this.unseen = 0;
      } else if (same && this.early) this.unseen = 0;
      else {
        this.begin(drive);
        join = JOIN.swing;
      }
    } else if (this.clip && !this.settling) {
      // The sim's attack is over: let what is drawn run out, then settle.
      this.sim += real;
      this.unseen += real;
      if (!this.early && this.sim < this.length - 0.05) this.settling = true;
      else if (this.early && (attacking || this.unseen > EARLY_GRACE)) {
        this.clip = null;
        return attacking ? JOIN.action : JOIN.locomotion;
      }
    }
    if (!this.clip) return 0;

    const wantLegs = 1 - Math.min(1, Math.max(0, (speed - STANDING) / (MOVING - STANDING)));
    this.legs = join > 0 ? wantLegs : damp(this.legs, wantLegs, LEGS_RATE, dt);
    if (join === 0) this.advance(dt);
    const over = this.settling || this.time >= this.length;
    // Something else to do, or somewhere to go: leave the swing for it.
    if (over && (otherAction || speed > STANDING)) {
      this.clip = null;
      return otherAction ? JOIN.action : JOIN.locomotion;
    }
    if (otherAction && !attacking && !this.early) {
      this.clip = null;
      return JOIN.action;
    }
    if (this.time >= this.length + this.settleLength) {
      this.clip = null;
      return JOIN.locomotion;
    }
    return join;
  }

  private motionIs(name: string): boolean {
    return this.clip!.clip.name === name;
  }

  private begin(d: SwingDrive): void {
    this.clip = this.clips.get(d.motion) ?? null;
    this.id = d.id;
    this.early = d.early;
    this.windup = d.windup;
    this.active = d.active;
    this.recovery = d.recovery;
    this.sim = d.elapsed;
    // From its first moment, not from where the sim already is: the start is what sells it.
    this.time = Math.min(Math.max(d.elapsed, 0.017), 0.034);
    this.settling = false;
    this.unseen = 0;
  }

  private get length(): number {
    return this.windup + this.active + this.recovery;
  }

  private get settleLength(): number {
    const spec = this.clip!.clip.spec;
    return phaseSeconds(spec, 4) - phaseSeconds(spec, 3);
  }

  private advance(dt: number): void {
    if (dt <= 0) return;
    if (this.settling && this.time < this.length) {
      // Cut off by the sim (rare): run out what is left at speed.
      this.time = Math.min(this.length, this.time + dt * CATCH_UP);
      return;
    }
    const meant = this.sim - this.lag;
    const gap = meant - this.time;
    let rate = 1;
    if (this.early) {
      // Ease into the drawn-back pose, never past it.
      rate = Math.min(1, Math.max(0, (this.windup * EARLY_REACH - this.time) / 0.04));
    } else if (gap > 1e-3) rate = Math.min(CATCH_UP, 1 + gap / Math.max(dt, 0.05));
    else if (gap < -1e-3 && this.time < this.windup) {
      // Ahead of the sim: meet it where the strike begins.
      rate = Math.max(WAIT, (this.windup - this.time) / Math.max(1e-3, this.windup - meant));
    } else if (gap < -1e-3) rate = this.time >= this.length ? 1 : 0.85;
    this.time += dt * rate;
  }

  private phase(t: number): number {
    const { windup: w, active: a, recovery: r } = this;
    if (t < w) return t / w;
    if (t < w + a) return 1 + (t - w) / a;
    if (t < w + a + r) return 2 + (t - w - a) / r;
    return Math.min(4, 3 + (t - this.length) / this.settleLength);
  }

  /** Write the swing's pose over the one the bones hold. */
  apply(): void {
    const bound = this.clip;
    if (!bound) return;
    const { clip, bones, lower, moved } = bound;
    const at = (phaseSeconds(clip.spec, this.phase(this.time)) / clip.seconds) * (clip.frames - 1);
    const f = Math.min(clip.frames - 2, Math.floor(at));
    const u = Math.min(1, at - f);
    const n = bones.length;
    const legs = this.legs;
    const row = f * n;
    sample(clip.quats, row + bound.hips, n, u, hipsSwing);
    for (let i = 0; i < n; i++) {
      const bone = bones[i]!;
      if (!lower[i]) sample(clip.quats, row + i, n, u, bone.quaternion);
      else if (legs > 1e-3) {
        sample(clip.quats, row + i, n, u, q);
        if (legs > 0.999) bone.quaternion.copy(q);
        else bone.quaternion.slerp(q, legs);
      }
    }
    // The walk turns and tips the hips its own way: the waist makes up the difference.
    if (legs <= 0.999) {
      hipsNow.copy(bones[bound.hips]!.quaternion).conjugate();
      const abdomen = bones[bound.waist]!.quaternion;
      abdomen.premultiply(hipsSwing).premultiply(hipsNow);
    }
    const m = moved.length;
    if (legs > 1e-3) {
      for (let i = 0; i < m; i++) {
        const a = (f * m + i) * 3;
        const b = a + m * 3;
        const p = clip.positions;
        v.set(
          p[a]! + (p[b]! - p[a]!) * u,
          p[a + 1]! + (p[b + 1]! - p[a + 1]!) * u,
          p[a + 2]! + (p[b + 2]! - p[a + 2]!) * u,
        );
        moved[i]!.position.lerp(v, legs);
      }
    }
  }
}
