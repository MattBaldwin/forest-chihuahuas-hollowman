/**
 * Plays authored swings (`swing.ts`) on a body, on the sim's clock (#310).
 *
 * The sim owns when an attack winds up, strikes and recovers; this only draws it. The drawn time
 * follows the sim's: a swing shown a moment early (from the tap, before the tick that starts it)
 * runs a little slow until the strike, where the two meet exactly; one held by a hit pause runs a
 * little fast until it has caught up. A swing with a target in reach is played as the blend of its
 * close and lunging versions that touches at that distance, on the tick the sim lands it, and
 * waits there, weapon on the body, until the authority's hit arrives. The upper body always plays the swing. The legs play it
 * while standing, and keep walking while moving, with the waist turned so the weapon still
 * travels the path the sim sweeps.
 */
import { damp } from '@fch/shared';
import { type Object3D, Quaternion, Vector3 } from 'three';
import type { ResolvedAttack } from '@fch/sim';
import {
  ARM_SHARE,
  DRAWN_BODY,
  DRAWN_SHARE,
  bendTo,
  bentTouch,
  reachFor,
  touchDistance,
} from './contact';
import { enterAt, FOLLOWED, phaseSeconds, type SwingClip } from './swing';

/** What of an attack decides where it lands (`sweepStrike`). */
export type Strike = Pick<ResolvedAttack, 'active' | 'arc' | 'sweep' | 'reach' | 'hitRadius'>;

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
  /** The strike as the sim sweeps it, to know what it will hit. Absent: it is aimed at nothing. */
  strike?: Strike;
  /** Swung at this height whatever stands there (m above the feet): a flat swing at the head (#333). */
  height?: number;
  /** The body has yet to turn by so much to face it (rad, + left); absent: not known, or not at all. */
  turns?: number;
}

/** What a swing is aimed at (reused by its owner every frame). */
export interface SwingTarget {
  /** From the attacker's middle to the target's (m, at the body's own scale), and how far to its left (rad). */
  distance: number;
  bearing: number;
  /** When the sim lands it (s after the wind-up ends), or below 0: it is out of the strike. */
  after: number;
  /** The height the sim strikes it at (m above the attacker's feet) when that is not the shoulder's. */
  height?: number | undefined;
  /** Its hit capsule's radius (m), when it is not a player's. */
  radius?: number | undefined;
  /** A metre of the world, at the body's own scale. */
  metre?: number;
  /** How much later than that the weapon is there, for those it goes through on the way (s). */
  late?: number;
  /** Others stand further on in its way, the last of them this far to the left (rad). */
  onward?: number | undefined;
  /** How fast they come nearer by themselves (m/s). */
  runs?: number;
  /** They are yet to be drawn in this picture: what one sees of them is the last one's. */
  behind?: boolean;
  /** Who it is (an entity id), when the aim knows. */
  id?: number | undefined;
}

/**
 * Finds what a strike is about to hit (null: nothing). `closing`: how much nearer the attacker may
 * still get before it lands (m); `keep`: whom it is on its way to already (an entity id).
 */
export type SwingAim = (strike: Strike, closing: number, keep?: number) => SwingTarget | null;

/** Up to this speed the legs belong to the swing, past it to the walk (m/s): half of each slides. */
const STANDING = 0.25;
const LEGS_RATE = 10;
/** A stand carried further than this since its swing began is a walk after all (m). */
const LUNGE_MOST = 1.1;
/** How fast the drawn time may run while it meets the sim's. */
const CATCH_UP = 1.6;
/** ... and in a strike already known to land: what the blow does waits for it. */
const STRIKE_UP = 1.3;
/**
 * Nor is a blow at nobody at its end sooner than this (s): a punch's fist was out in one picture
 * (#393).
 */
const SEEN_OUT = 0.2;
/** One made to wait for whoever came into it late gives so much of that back a second, once it lands (s). */
const MAKES_UP = 0.5;
/**
 * Where the weapon is fully drawn back (a share of the wind-up); the strike is the rest, always at
 * full speed. Time to spare before the hit is spent coiling up to here, never hanging still.
 */
const LOADED = 0.45;
/** Where a swing made to follow another sets off when it follows none (a phase): arm already back. */
const OUTSET = 0.34;
/** Until it has been measured, the authority's answer is taken to come so long after (s). */
const EXPECTS = 0.067;
/** ... and the sim to begin a blow so long after the tap (s). */
const STARTS = 0.045;
/** The least the first half of the follow-through takes (s). */
const THROUGH = 0.07;
/**
 * ... and claws that have landed drag through what they tore for so long (s). As the recording has it, out
 * of the hit's pause the hand went from their thigh to beside its own head, and the back up, in one picture.
 */
const DRAGS = 0.3;
/** ... at first slowly (the power of the time): nearly all of the way is in the first third of it. */
const TEARS_LOOSE = 1.7;
/** ... and comes home no faster than this, of the recording's own pace. */
const DRAGS_HOME = 0.55;
/** With time to spare the strike takes this many times its length: seen on its way, still quick. */
const EASY = 1.3;
/**
 * A wind-up longer than the swing was made for goes into the coil: the strike itself takes no more
 * than this many times its own length. (A creature shows for half a second that it is about to
 * strike; it does not strike in slow motion.)
 */
const SLOWEST = 2;
/** A blow at nothing goes through the moment of contact no slower than this. */
const AT_NOTHING_PASSES = 0.7;
/**
 * On the move, the last part of the way back (from this phase) goes at this rate: as the swing ends
 * the body turns to where it runs as well, and the two together whipped the weapon round.
 */
const COMING_BACK = 2.5;
/**
 * Off the follow-through (from this phase) the arm swings back round to guard no faster than this:
 * nothing depends on when it gets there, and at the sim's pace it was round in two frames.
 */
const RETURN = 2.2;
const RETURN_RATE = 0.65;
const BACK_RATE = 0.6;
/**
 * Two who strike each other on one tick both land (ADR 0031): a blow that is known to is finished,
 * for at most this long (s), before the one who struck it reels (#372).
 */
const FINISHES = 0.2;
/** A remote swing plays on this long (s) with no sign of it in the snapshots yet. */
const UNSEEN_GRACE = 0.15;
/**
 * An early swing draws back this far into its wind-up and waits there for the sim (a finger still
 * resting on the button); one whose press goes nowhere is dropped after `EARLY_GRACE` s.
 */
const EARLY_REACH = 0.34;
const EARLY_GRACE = 0.06;
/** The most a local swing is held back to meet the authority's hits (s). */
const MAX_LAG = 0.12;
/**
 * Until a swing has measured the lag, the drawing back is paced as if it were this long (s), so it
 * does not rush there and hang. Only the pace: the strike still meets the tick.
 */
const FIRST_LAG = 0.09;
/**
 * A swing out of the one before begins as that one's follow-through (to this phase), which it does
 * not hurry, late or not: there the weapon is at its fastest already.
 */
const FLOWS_ON = 0.25;
const FLOW_RATE = 0.6;
/** A chained swing at nothing is drawn back no faster than this, late or not. */
const AT_NOTHING = 1;
/**
 * A chained swing begun with the weapon still on the last target has the whole way round to go in
 * the time of the strike alone: then the weapon's end goes evenly over all of it. Begun from this
 * phase of its wind-up on, it has time for the coil. `GATHERS`: how much faster it ends than begins
 * (below 0: slower, as the last frame also makes up what the sim is ahead).
 */
const HAS_TIME = 0.25;
const GATHERS = -0.15;
/** It sets off from rest, up to its even pace, over this share of the way's time. */
const SETS_OFF = 0.3;
/** An early swing moves off at full speed this far into its wind-up, then at this rate. */
const EARLY_START = 0.12;
const EARLY_RATE = 0.6;
/**
 * Until the authority says the blow lands, the weapon waits this long before the target (s): near
 * enough to arrive within the frame the word does, far enough that it is not seen touching yet.
 */
const SHORT = 0.014;
/** The speed it comes off the target at (a share), and how long until it is at full speed (s). */
const RELEASE = 0.1;
const RELEASE_SECONDS = 0.07;
/** The weapon waits for the target this long (s) for the authority's word, then swings through. */
const HOLD = 0.12;
/**
 * …and once on the target, so long again, however long it waited before it (s): the blow came just as
 * it let go, and the pause held it a quarter turn past the wound.
 */
const HOLDS_ON_IT = 0.07;
/** It goes through no more of its phases than this in a second, up to the blow. */
const FASTEST_PHASE = 8;
/** ... nor through more than this many times as many as it has time for. */
const HURRIES = 1.25;
/** Ahead of the sim, or in step with it (s), there is no hurry: the weapon's end goes no faster than this (m/s). */
const IN_STEP = 0.015;
const FASTEST_TIP = 48;
/** This share of a frame short of the target counts as there. */
const NEAR_ENOUGH = 0.25;
/** The blend of a swing at nothing: a comfortable step. */
const FREE_REACH = 0.45;
const REACH_RATE = 30;
/** Drawing back, or with the target gone, there is time: the pose is not thrown about. */
const COIL_REACH_RATE = 9;
/**
 * The blend goes no faster than this, in shares of the way from the closest blow to the longest lunge (1/s). An
 * enemy who steps in during the strike is a third of it nearer in two frames, and the hips were pulled back with them.
 */
const REACH_FASTEST = 1.5;
/** A strike that sweeps less than this (rad) comes down rather than across. */
const ACROSS = 0.7;
/** The most the body turns to a target that is not straight ahead (rad), and how fast. */
const TURN = 0.6;
const TURN_RATE = 11;
/** Back to straight ahead, or while it is still drawing back: slower. */
const EASY_TURN_RATE = 7;
/** On through one to others, the waist goes with the arm (rad/s). */
const GOES_ROUND = 13;
/** A walking body gets this far ahead of itself for a blow (m), this fast at most (m/s) ... */
const LEAD_MOST = 0.6;
const LEAD_FASTEST = 2.4;
/** ... and someone else's, which may have to go `FURTHER` in the same frames. */
const LEAD_THEIRS = 2.15;
/** ... a little further than the swing itself, which stands lower than a walk does (m) ... */
const LEAD_OVER = 0.06;
/** ... further still for someone else, whose target may be drawn that much further on than it is hit ... */
const FURTHER = 0.65;
const FURTHER_FASTEST = 2.4;
const FURTHER_BACK = 0.45;
/** Once it has landed, a body that loses its room gives way at this share of the fastest. */
const GIVES_BACK = 0.1;
/**
 * ... but not in the rest of the draw back, which whips the body itself: in this first share of it,
 * and from the drawn-back pose on, easing in over this share of the strike.
 */
const FURTHER_EARLY = 0.45;
const FURTHER_EASES = 0.25;
const FURTHER_FIRST = 0.6;
/** ... setting off for it this many times as long before the blow as it takes at the fastest. */
const LATE = 1.5;
/** How fast someone else's lunge may still close on its target (m/s). */
const CLOSES = 2;
/** ... and falls back this fast. */
const LEAD_BACK = 0.8;
/** A stick's length past the fist (m), until something is held. */
const WEAPON = 0.6;
/** How long joins take (s): into a swing, into the next of a chain, out of one, out of one into a dodge, and into the walk or idle. */
export const JOIN = {
  swing: 0.12,
  onward: 0.15,
  action: 0.12,
  dodge: 0.24,
  locomotion: 0.24,
} as const;

/** From this phase on a blow has done its work: the claws are off whom they hit. */
const SPENT = 1;

/** ... and the longest into a swing with a long wind-up. */
const SET_OFF_MOST = 0.3;
/** ... or that begins with the arm drawn back, out of a body that may be bent right over. */
const SET_BACK_MOST = 0.5;

const q = new Quaternion();
const lunge = new Quaternion();
const hipsNow = new Quaternion();
const hipsSwing = new Quaternion();
const next = new Quaternion();
const v = new Vector3();

/** Bone `i` between its pose in this row and the next (`n` bones to a row), `w` into the lunge. */
function sample(
  clip: SwingClip,
  i: number,
  n: number,
  u: number,
  w: number,
  out: Quaternion,
): Quaternion {
  const { quats, far } = clip;
  out.fromArray(quats, i * 4).slerp(next.fromArray(quats, (i + n) * 4), u);
  if (w < 1e-3) return out;
  lunge.fromArray(far.quats, i * 4).slerp(next.fromArray(far.quats, (i + n) * 4), u);
  return out.slerp(lunge, w);
}

/** A number between this row and the next, `w` into the lunge. */
function place(clip: SwingClip, a: number, b: number, u: number, w: number): number {
  const p = clip.positions;
  const f = clip.far.positions;
  const near = p[a]! + (p[b]! - p[a]!) * u;
  return near + (f[a]! + (f[b]! - f[a]!) * u - near) * w;
}

/** The strike's own time, 0 to 1 (`SwingSpec.early`). */
const even = (u: number, early: number): number => u + early * u * u * (1 - u);

interface BoundClip {
  readonly clip: SwingClip;
  readonly bones: readonly Object3D[];
  /** Per bone: the legs' (left to the walk while moving). */
  readonly lower: readonly boolean[];
  readonly hips: number;
  readonly waist: number;
  readonly moved: readonly Object3D[];
  /** The distance each step of the blend touches at, for the weapon held. */
  touches: readonly number[];
  /** The same for a target struck at another height, worked out as the swing aims. */
  readonly bent: Float32Array;
}

export class SwingLayer {
  private readonly clips = new Map<string, BoundClip>();
  /** The upright, in the frame the hips are posed in. */
  private readonly up = new Vector3(0, 1, 0);
  /** The body's left (it is drawn facing -Z), in the same frame: what it bends about. */
  private readonly side = new Vector3(-1, 0, 0);
  /** Straight ahead, in that frame, and how long a unit of it is in the world (m). */
  private readonly front = new Vector3(0, 0, -1);
  private scale = 1;
  private readonly hips: Object3D | null;
  /** The hips, and whatever a swing moves that does not hang from them. */
  private carried: readonly Object3D[] = [];
  /** How far the walking body has got ahead of itself for a blow, and where a walk has the hips (m). */
  private ahead = 0;
  private walkAhead = 0;
  /** ... and how much further for a target beyond its reach, in its own metres (`goFurther`). */
  private further = 0;
  /** ... of which there was room for this much, and how much that may change in this frame (m). */
  private given = 0;
  private gives = 0;
  private metre = 1;
  private readonly frame: Object3D | null;
  private readonly arm: Object3D | null;
  private clip: BoundClip | null = null;
  private id = Number.NaN;
  /** The attack the body has already left: the sim's may outlast it by a frame, and it is over. */
  private left = Number.NaN;
  private early = false;
  /** Someone else's: it follows their snapshots, and nothing confirms it. */
  private remote = false;
  /** How fast the sim carries the body (m/s). */
  private pace = 0;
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
  /** `lag` has been measured on this body. */
  private measured = false;
  /** The word came since the last frame: this frame's clock says how late it was. */
  private confirmed = false;
  /** The swing is over and the body is settling. */
  private settling = false;
  private legs = 1;
  /** It set off from a stand, and has been carried this far since (m). */
  private stood = false;
  private strode = 0;
  /** A remote attack announced by its event, not yet taken up. */
  private announced: SwingDrive | null = null;
  private unseen = 0;
  /** So long its attack has been over for the sim, and it still finishes (s). */
  private over = 0;
  /** What it is aimed at; null: nothing in reach. */
  private target: SwingTarget | null = null;
  private strike: Strike | undefined;
  private level: number | undefined;
  /** Asked every frame while the strike can still be shaped. */
  aim: SwingAim | null = null;
  private weapon = WEAPON;
  /** How far it is into the lunge (0..1), and how far the body is turned to the target (rad). */
  private reach = FREE_REACH;
  private turn = 0;
  /** How far the waist bends to strike at the target's height (rad, down is +). */
  private bend = 0;
  /** The blow landed (or was waited for long enough): the weapon may go on. */
  private landed = false;
  /** The authority's word that this blow lands has come. */
  private known = false;
  /** The hit comes this long after the wind-up (s); settled once the strike begins. */
  private after = 0;
  /** ... of which the weapon takes this much to go through others first (s). */
  private late = 0;
  private held = 0;
  private on = 0;
  /** The phase it was taken up at, out of the swing before it. */
  private entry = 0;
  private follows = false;
  private begun = 0;
  /** The phase it sets off from standing at: past the part that comes out of another swing. */
  private outset = 0;
  /** Body time since the weapon came off the target (s). */
  private since = Infinity;

  constructor(
    find: (name: string) => Object3D | undefined,
    clips: Readonly<Record<string, SwingClip>>,
    lowerBody: readonly string[],
    names: { hips: string; waist: string; arm: string },
  ) {
    this.hips = find(names.hips) ?? null;
    const frame = this.hips?.parent;
    this.frame = frame ?? null;
    this.arm = find(names.arm) ?? null;
    if (frame) {
      frame.updateWorldMatrix(true, false);
      this.up.applyQuaternion(frame.getWorldQuaternion(q).conjugate());
      this.side.applyQuaternion(q);
      this.front.applyQuaternion(q);
      this.scale = v.setFromMatrixScale(frame.matrixWorld).y;
    }
    for (const clip of Object.values(clips)) {
      const bones = clip.bones.map((n) => find(n));
      const moved = clip.moved.map((n) => find(n));
      if (bones.includes(undefined) || moved.includes(undefined)) continue;
      this.carried = (moved as Object3D[]).filter((b) => b.parent === frame);
      this.clips.set(clip.name, {
        clip,
        bones: bones as Object3D[],
        lower: clip.bones.map((n) => lowerBody.includes(n)),
        hips: clip.bones.indexOf(names.hips),
        waist: clip.bones.indexOf(names.waist),
        moved: moved as Object3D[],
        touches: clip.contacts.map((c) => touchDistance(c, WEAPON)),
        bent: new Float32Array(clip.contacts.length),
      });
    }
  }

  has(motion: string | undefined): boolean {
    return motion !== undefined && this.clips.has(motion);
  }

  /** Whom it is aimed at (an entity id); undefined: nobody, or the aim does not say. */
  get at(): number | undefined {
    return this.target?.id;
  }

  /** The same, while it has yet to land. */
  get onItsWayTo(): number | undefined {
    return this.clip && !this.settling && !this.landed ? this.target?.id : undefined;
  }

  /** Counts the swings begun, to tell one from the next. */
  get current(): number {
    return this.begun;
  }

  get playing(): boolean {
    return this.clip !== null;
  }

  /**
   * The weapon has yet to reach a target the sim is about to hit: whatever that hit shows belongs
   * on the frame it does (`land`).
   */
  get striking(): boolean {
    return (
      this.clip !== null &&
      !this.settling &&
      this.target !== null &&
      !this.landed &&
      this.time < this.contact - 1e-4
    );
  }

  /** On through whom it has hit: how far to its left the last of those in its way stands (rad). */
  get onward(): number | undefined {
    return this.landed && this.goesThrough ? this.target!.onward : undefined;
  }

  /** Its blow has landed, and is not over. */
  get landedOn(): boolean {
    return (
      this.clip !== null && this.landed && !this.settling && this.time < this.windup + this.active
    );
  }

  /** It does not stop at whom it hits: there are more in its way. */
  get goesThrough(): boolean {
    // (Knocked out of a blow there is none to go on with: the hand was at the next one in one picture.)
    if (!this.clip || this.settling) return false;
    return this.time >= this.contact - 1e-4 && this.target?.onward !== undefined;
  }

  /** The authority says the blow this swing is on the way to lands: the weapon may touch. */
  expectHit(): void {
    this.known = true;
  }

  /** The authority's hit is being shown now: the weapon need not wait for it any longer. */
  land(): void {
    if (!this.landed) this.since = 0;
    this.landed = true;
  }

  /** It strikes with claws (see `DRAGS`). */
  drags = false;

  /** The weapon in hand reaches `length` m past the fist. */
  setWeapon(length: number): void {
    if (length === this.weapon) return;
    this.weapon = length;
    for (const c of this.clips.values())
      c.touches = c.clip.contacts.map((w) => touchDistance(w, length));
  }

  /** The share of the legs that play the swing (0 while nothing plays). */
  get legWeight(): number {
    return this.clip ? this.legs : 0;
  }

  /** What carries the body is the step of its own blow, from a stand; and no walk. */
  get ownStep(): boolean {
    return this.clip !== null && this.stood && this.strode <= LUNGE_MOST;
  }

  /** When each foot steps, while the legs carry a body from a stand into its blow; else null. */
  get lunge(): SwingClip['lunge'] | null {
    if (!this.clip || !this.stood || this.strode > LUNGE_MOST) return null;
    return this.clip.clip.lunge ?? null;
  }

  /** How long the sim still winds up for its blow (s; 0: it strikes, or there is none). */
  get windsUp(): number {
    return this.clip && !this.settling ? Math.max(0, this.windup - this.sim) : 0;
  }

  /** Its own blow is on its way and lands within `seconds`. */
  due(seconds: number): boolean {
    if (!this.clip || this.settling || this.landed) return false;
    const left = this.contact - this.time;
    return left > 1e-4 && left < seconds;
  }

  /** The drawn phase (0..4), and how long the whole way to contact takes (s). */
  get drawnPhase(): number {
    return this.clip ? this.phase(this.time) : 4;
  }
  get untilContact(): number {
    return this.contact;
  }
  /** How long until its weapon is there (s; 0: it is, or nothing is on its way). */
  get secondsToGo(): number {
    return this.clip && !this.landed ? Math.max(0, this.contact - this.time) : 0;
  }

  /** The blow being drawn, for a body that poses itself (`blow-body.ts`); null: none. */
  get blow(): {
    id: number;
    motion: string;
    left: number;
    holds: boolean;
    turns: number;
    early: boolean;
    at: SwingTarget | null;
  } | null {
    if (!this.clip || this.settling) return null;
    const { clock } = this;
    const there = this.time >= this.contact - 1e-4;
    clock.id = this.begun;
    clock.motion = this.clip.clip.name;
    const lag = this.measured || this.remote ? this.lag : EXPECTS;
    // (Drawn from the tap: the sim starts it on its next tick.)
    const starts = this.early ? Math.max(0, STARTS - this.waited) : 0;
    clock.left = there
      ? 0
      : Math.max(SHORT, this.contact + starts + lag - this.sim - this.framed / 2);
    clock.at = this.target;
    clock.turns = this.turns;
    clock.holds = there && this.target !== null && !this.landed;
    clock.early = this.early;
    return clock;
  }
  /** The world's time of this frame (s). */
  private framed = 0;
  /** How long it has been drawn before the sim began it (s). */
  private waited = 0;
  /** The body has yet to turn by so much to face it (rad). */
  private turns = 0;
  private readonly clock = {
    id: 0,
    motion: '',
    left: 0,
    holds: false,
    turns: 0,
    early: false,
    at: null as SwingTarget | null,
    trunk: null as null,
  };

  /** Which way the blow playing sweeps: 1 to its right, -1 to its left, 0 straight down or none. */
  get across(): number {
    const s = this.clip ? this.strike : undefined;
    return s && s.arc > ACROSS ? (s.sweep ?? 1) : 0;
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
    this.confirmed = true;
  }

  /** A remote fighter's attack began (`ATTACK_STARTED`). */
  announce(drive: SwingDrive): void {
    this.announced = drive;
  }

  /**
   * Take this frame's attack (null: none; undefined: a remote fighter, whose attacks are
   * announced). `dt` is the body's time (0 in a hit pause), `real` the world's; `reels`: a blow has it. Returns how long
   * the join to the new animation should take, or 0 when nothing changed.
   */
  update(
    drive: SwingDrive | null | undefined,
    attacking: boolean,
    otherAction: boolean,
    speed: number,
    dt: number,
    real: number,
    reels = false,
  ): number {
    this.framed = real;
    this.waited += real;
    let join = 0;
    const finishes = reels && this.finishes;
    const standing = this.legWeight > 0.5;
    this.remote = drive === undefined;
    this.pace = speed;
    if (drive === undefined) {
      if (this.announced) {
        this.begin(this.announced);
        this.announced = null;
        join = this.setOff;
      } else if (this.clip && !this.settling) {
        this.sim += real;
        this.unseen = attacking ? 0 : this.unseen + real;
        if (finishes) this.over += real;
        if (!finishes && this.unseen > UNSEEN_GRACE && this.sim < this.length) this.settling = true;
      }
    } else if (drive && drive.id === this.left && !this.clip) {
      return 0;
    } else if (drive && this.clips.has(drive.motion)) {
      const same = this.clip !== null && !this.settling && this.motionIs(drive.motion);
      if (same && (drive.id === this.id || (this.early && !drive.early))) {
        this.id = drive.id;
        this.early = drive.early;
        this.sim = drive.elapsed;
        this.turns = drive.turns ?? 0;
        this.unseen = 0;
      } else if (same && this.early) this.unseen = 0;
      else {
        this.begin(drive);
        join = this.setOff;
      }
    } else if (this.clip && !this.settling) {
      // The sim's attack is over: let what is drawn run out, then settle.
      this.sim += real;
      this.unseen += real;
      if (finishes) this.over += real;
      else if (!this.early && this.sim < this.length - 0.05) this.settling = true;
      else if (this.early && (attacking || this.unseen > EARLY_GRACE)) {
        this.clip = null;
        return attacking ? JOIN.action : JOIN.locomotion;
      }
    }
    if (!this.clip) return 0;
    if (this.givesUp && join === 0) {
      this.givesUp = false;
      this.clip = null;
      this.left = this.id;
      return JOIN.action;
    }
    this.givesUp = false;
    if (this.confirmed && !this.early) {
      this.confirmed = false;
      // Half a frame on top: the hit's word is then there when the weapon is, and both show in the
      // same frame, rather than the weapon being there one frame before.
      if (!this.settling && !this.landed && this.time < this.contact)
        this.lag = Math.min(MAX_LAG, this.sim + real / 2);
      this.measured = true;
    }

    // Its blow is known to land, and on its way: it goes where it was going. By the snapshot those it
    // went through may be dead by now, and the next nearest is somewhere else.
    const settled = this.known && this.target !== null;
    if (join > 0 || (!settled && this.time < this.contact - 1e-4)) {
      const keep = join > 0 ? undefined : this.target?.id;
      const t = this.strike && this.aim ? this.aim(this.strike, this.closing, keep) : null;
      this.target = t && t.after >= 0 ? t : null;
    }
    this.follow(join > 0, dt);
    if (join > 0) {
      this.stood = speed <= STANDING || standing;
      this.strode = 0;
    } else this.strode += speed * real;
    const wantLegs = speed > STANDING && !this.lunge ? 0 : 1;
    // (A blow chained on from a stand steps in at once: its legs go over to the walk, not into it.)
    const hands = join === 0 || (this.follows && standing);
    this.legs = hands ? damp(this.legs, wantLegs, LEGS_RATE, dt) : wantLegs;
    if (join === 0) this.advance(dt, real);
    const over = this.settling || this.time >= this.length;
    // Something else to do, or somewhere to go: leave the swing for it.
    if (over && (otherAction || speed > STANDING)) {
      this.clip = null;
      if (!this.early) this.left = this.id;
      return otherAction ? JOIN.action : JOIN.locomotion;
    }
    if (otherAction && !attacking && !this.early && !finishes) {
      this.clip = null;
      return JOIN.action;
    }
    if (this.time >= this.length + this.settleLength) {
      this.clip = null;
      return JOIN.locomotion;
    }
    return join;
  }

  private givesUp = false;

  /**
   * Struck: what is left of a blow that has done its work is let go, and the body is the hit's. False: it
   * is yet to land, on the first of them or on others, and goes on.
   */
  giveUp(): boolean {
    if (!this.clip || this.goesThrough || this.drawnPhase < SPENT) return false;
    this.givesUp = true;
    return true;
  }

  /** Its blow is known to land and has yet to, on the first of them or on the others. */
  private get finishes(): boolean {
    return (
      this.clip !== null &&
      this.known &&
      !this.settling &&
      this.over < FINISHES &&
      this.time < this.windup + this.active &&
      (!this.landed || this.goesThrough)
    );
  }

  /** How long the body takes into the swing that just began (s): longer when it has the time. */
  private get setOff(): number {
    return this.follows
      ? JOIN.onward
      : // One that begins with its arm drawn back has that way still to go: nearly up to the blow.
        Math.max(
          JOIN.swing,
          this.outset > 0
            ? Math.min(SET_BACK_MOST, this.contact * 0.85)
            : Math.min(SET_OFF_MOST, this.loaded * 0.75),
        );
  }

  /** It goes on out of the blow before it, from the moment that one had got to. */
  get chained(): boolean {
    return this.clip !== null && this.follows;
  }

  /** It carries the body in on steps of its own (and its arm goes up with them). */
  get stepsIn(): boolean {
    return this.clip?.clip.lunge !== undefined;
  }

  private motionIs(name: string): boolean {
    return this.clip!.clip.name === name;
  }

  private begin(d: SwingDrive): void {
    const next = this.clips.get(d.motion) ?? null;
    const follows = next?.clip.follows;
    // Out of the swing before it, from the very moment that one has got to.
    this.follows =
      follows !== undefined &&
      this.clip !== null &&
      !this.settling &&
      this.motionIs(follows.motion) &&
      this.phase(this.time) >= FOLLOWED[0] - 1e-3;
    this.entry = this.follows ? enterAt(follows!, this.phase(this.time)) : 0;
    this.begun++;
    this.waited = 0;
    this.outset = follows && !this.follows ? OUTSET : 0;
    this.clip = next;
    this.id = d.id;
    this.early = d.early;
    this.windup = d.windup;
    this.active = d.active;
    this.recovery = d.recovery;
    this.strike = d.strike;
    this.level = d.height;
    this.sim = d.elapsed;
    this.turns = d.turns ?? 0;
    // From its first moment, not from where the sim already is: the start is what sells it.
    this.time = Math.min(Math.max(d.elapsed, 0.017), 0.034) + this.entry * d.windup;
    // Still coming off the last target: it goes on gathering speed.
    if (this.follows) {
      this.time = this.entry * d.windup;
    } else this.since = Infinity;
    this.settling = false;
    this.unseen = 0;
    this.landed = false;
    this.known = false;
    this.held = 0;
    this.on = 0;
    this.over = 0;
  }

  /** Reach and turn for the target, while the strike can still be shaped. */
  private follow(now: boolean, dt: number): void {
    const t = this.target;
    const open = !this.settling && this.time < this.contact - 1e-4;
    if (now || this.time < this.loaded) {
      const { loaded } = this;
      this.late = t?.late ?? 0;
      this.after = (t ? t.after : this.unhurried) + this.late;
      // As far drawn back as it was, though the blow now lands sooner or later (the body turned): by
      // the time alone it stood still, and then leapt into the coil.
      if (!now && !this.follows) this.time *= this.loaded / loaded;
      this.waitsFor = 0;
    } else if (open && !this.known && t && t.after + this.late > this.after) {
      // (Walked past, they come into it later than it looked: it takes that long, and does not wait.)
      this.waitsFor += t.after + this.late - this.after;
      this.after = t.after + this.late;
    } else if (this.known && this.waitsFor > 0) {
      // The word of it is there already: it no longer waits, and what the hit shows waits for it. (All
      // at once, the weapon was on them in one picture, a metre and a half on.)
      const by = this.time < this.contact ? Math.min(this.waitsFor, dt * MAKES_UP) : 0;
      this.after -= by;
      this.time = Math.min(this.time, this.contact);
      this.waitsFor = by > 0 ? this.waitsFor - by : 0;
    }
    if (open || now) {
      const rate = t && this.time >= this.loaded ? REACH_RATE : COIL_REACH_RATE;
      const reach = t ? reachFor(this.touchesFor(t), t.distance) : FREE_REACH;
      const most = REACH_FASTEST * dt;
      const by = damp(this.reach, reach, rate, dt) - this.reach;
      this.reach = now ? reach : this.reach + Math.max(-most, Math.min(most, by));
      const height = this.level ?? t?.height;
      const bend = height === undefined ? 0 : this.bendFor(height);
      this.bend = now ? bend : damp(this.bend, bend, rate, dt);
    }
    const turn =
      t && !this.settling && this.time < this.windup + this.active
        ? Math.max(-TURN, Math.min(TURN, t.bearing))
        : 0;
    if (this.goesThrough && this.toOthers !== 0) {
      const most = GOES_ROUND * dt;
      this.turn += Math.max(-most, Math.min(most, this.toOthers));
    } else if (open || turn === 0)
      this.turn = damp(
        this.turn,
        turn,
        turn === 0 || this.time < this.loaded ? EASY_TURN_RATE : TURN_RATE,
        dt,
      );
  }

  /** How long a blow at nobody takes past its wind-up (s): out no faster than one that lands. */
  private get unhurried(): number {
    // (A weapon swept round is seen all the way as it is.)
    if (!this.strike || this.strike.arc > ACROSS) return 0;
    return Math.max(0, Math.min(this.active, SEEN_OUT - this.windup));
  }

  /** So much longer it takes than it set out to, as they come into it later (s). */
  private waitsFor = 0;

  /** What is left to go round to the last of those in its way (rad). */
  private get toOthers(): number {
    if (this.time >= this.windup + this.active) return 0;
    return Math.max(-TURN, Math.min(TURN, this.target?.onward ?? this.turn)) - this.turn;
  }

  /** The distance each step of the blend touches this target at. */
  private touchesFor(t: SwingTarget): ArrayLike<number> {
    const { clip, touches, bent } = this.clip!;
    if (t.height === undefined && t.radius === undefined) return touches;
    const drawn = t.radius === undefined ? DRAWN_BODY.torso.radius : t.radius * DRAWN_SHARE;
    for (let i = 0; i < bent.length; i++) {
      const w = clip.contacts[i]!;
      const at = clip.bends[i]!;
      bent[i] =
        t.height === undefined
          ? touches[i]! + drawn - DRAWN_BODY.torso.radius
          : bentTouch(w, at, this.weapon, bendTo(w, at, this.weapon, t.height), drawn);
    }
    return bent;
  }

  /** The bend that lands the weapon at `height`, for the blend it is in. */
  private bendFor(height: number): number {
    const { contacts, bends } = this.clip!.clip;
    const step = this.reach * (contacts.length - 1);
    const i = Math.min(contacts.length - 2, Math.floor(step));
    const a = bendTo(contacts[i]!, bends[i]!, this.weapon, height);
    const b = bendTo(contacts[i + 1]!, bends[i + 1]!, this.weapon, height);
    return a + (b - a) * (step - i);
  }

  /** The share of the bend at this moment: into it before the blow lands, out of it after. */
  private get stoop(): number {
    const p = this.phase(this.time);
    const s = p < 2 ? Math.min(1, p / 0.9) : Math.max(0, 1 - (p - 2) / 1.2);
    return this.bend * s * s * (3 - 2 * s);
  }

  /** When the drawn weapon is on the target (s): the tick the sim lands it. */
  private get contact(): number {
    return this.windup + this.after;
  }

  /** When it is fully drawn back (s). */
  private get loaded(): number {
    // (As without the others on the way: only the strike itself takes longer for them.)
    const contact = this.contact - this.late;
    const own = this.clip!.clip.spec.seconds[0] * SLOWEST;
    return contact - (1 - LOADED) * Math.min(contact, own);
  }

  private get length(): number {
    return this.windup + this.active + this.recovery;
  }

  private get settleLength(): number {
    const spec = this.clip!.clip.spec;
    return phaseSeconds(spec, 4) - phaseSeconds(spec, 3);
  }

  private advance(dt: number, real: number): void {
    if (dt <= 0) return;
    if (this.settling && this.time < this.length) {
      // Cut off by the sim (rare): run out what is left at speed.
      this.time = Math.min(this.length, this.time + dt * CATCH_UP);
      return;
    }
    const meant = this.sim - this.lag;
    const gap = meant - this.time;
    const { contact } = this;
    let rate = 1;
    if (this.early) {
      // Ease into the drawn-back pose, never past it.
      const pace = this.time < this.windup * EARLY_START ? 1 : EARLY_RATE;
      const reach = Math.max(EARLY_REACH, this.entry + EARLY_START);
      rate = Math.min(pace, Math.max(0, (this.contact * reach - this.time) / 0.04));
    } else if (this.time < contact) {
      // Meet the sim where the weapon does: one steady pace to the coil, then the strike. (Behind,
      // both run a little fast.)
      const left = contact - meant;
      const expecting = !this.measured && !this.remote && this.sim < FIRST_LAG;
      const { loaded } = this;
      // (Out of another blow the way back is long, and wants the time itself.)
      const strike = (contact - loaded) * (this.follows ? 1 : EASY);
      const wait = left - strike + (expecting ? FIRST_LAG : 0);
      // With nothing to hit, nothing waits for it either.
      const hurry = this.follows && !this.target ? AT_NOTHING : CATCH_UP;
      rate =
        this.time < loaded
          ? Math.min(hurry, (loaded - this.time + dt * 0.5) / Math.max(dt, wait + dt * 0.5))
          : // Someone else's may land a moment late (what it does waits for it): never rushed.
            Math.min(
              this.remote ? 1 : this.known ? STRIKE_UP : CATCH_UP,
              (contact - this.time) / Math.max(1e-3, left),
            );
      const k = this.even;
      if (k > 0) {
        const steady = (contact - this.time) / Math.max(1e-3, left + (expecting ? FIRST_LAG : 0));
        rate += (Math.min(this.known ? STRIKE_UP : CATCH_UP, steady) - rate) * k;
      }
      // At nothing it does not wait for the sim's tick there: it would stand still for a frame, mid-blow.
      if (this.target === null && contact - this.time < dt)
        rate = Math.max(AT_NOTHING_PASSES, rate);
    } else if (gap > 1e-3) {
      // After a hit it drags through what it struck, and only then makes the time up.
      rate =
        this.target && this.landed && this.time < this.windup + this.active
          ? 1
          : Math.min(CATCH_UP, 1 + gap / Math.max(dt, 0.05));
    } else if (gap < -1e-3) rate = this.time >= this.length ? 1 : 0.85;
    if (this.follows && this.even < 0.5 && this.phase(this.time) < FLOWS_ON)
      rate = Math.min(rate, FLOW_RATE);
    // It never makes time up in the follow-through or on the way back: there it would whip round.
    if (this.time >= contact - 1e-4 && this.time < this.windup + this.active)
      rate = Math.min(1, rate);
    if (this.time < this.length && this.phase(this.time) > RETURN)
      rate = Math.min(rate, RETURN_RATE);
    if (this.legs < 0.5 && this.time < this.length && this.phase(this.time) > COMING_BACK)
      rate = Math.min(rate, BACK_RATE);
    if (this.drags && this.landed && this.time < this.length && this.phase(this.time) > 2)
      rate = Math.min(rate, DRAGS_HOME);
    const before = this.time;
    // Off the target it gathers speed again: a hold that ends at full speed reads as a cut.
    if (
      this.since < RELEASE_SECONDS &&
      !this.goesThrough &&
      (this.follows || before >= contact - 1e-4)
    ) {
      this.since += dt;
      // (The even way has its own setting off, `SETS_OFF`: both would leave it to one frame.)
      if (before >= contact - 1e-4 || this.even < 0.5)
        rate *= Math.min(1, RELEASE + (1 - RELEASE) * (this.since / RELEASE_SECONDS));
    }
    this.time += dt * rate;
    // (At nothing, there is nothing to wait: it stays with the sim.)
    if (before < contact && this.follows && this.target !== null)
      this.noFaster(before, dt, gap < IN_STEP);
    // What it hurried for is the blow: past it, no more of that.
    if (before < contact && this.time > contact && rate > 1)
      this.time = contact + (this.time - contact) / rate;
    // Early, it arrives with the sim and not a hair before.
    if (gap < 0 && before < contact && meant < contact && this.target !== null)
      this.time = Math.min(this.time, contact);
    // A hair short of the target looks like touching it, one frame before the hit shows.
    if (this.target && before < contact && contact - this.time < real * NEAR_ENOUGH)
      this.time = Math.max(this.time, contact);
    if (this.target && !this.landed && !this.known && before < contact) {
      const short = contact - SHORT;
      if (this.time > short) {
        this.held += real;
        if (this.held <= HOLD) this.time = Math.max(before, short);
        else {
          this.known = true;
          this.time = Math.min(this.time, contact);
        }
      }
      return;
    }
    // On the target: stay there until the blow is felt (or it turns out that it was not).
    if (this.target && !this.landed && before <= contact && this.time > contact) {
      this.held += real;
      this.on += real;
      if (this.held <= HOLD || this.on <= HOLDS_ON_IT) this.time = contact;
      else this.landed = true;
    }
  }

  /** Behind the sim, it hurries no more than the eye follows: what the hit shows waits for it. */
  private noFaster(from: number, dt: number, inStep: boolean): void {
    const most = this.phase(from) + Math.min(FASTEST_PHASE, HURRIES / this.contact) * dt;
    if (this.phase(from) < LOADED * 0.5) return;
    for (let i = 0; i < 6 && this.phase(this.time) > most; i++)
      this.time = from + (this.time - from) * 0.8;
    const { travel } = this.clip!.clip;
    if (!travel || !inStep) return;
    const far = this.travelled(this.phase(from)) + FASTEST_TIP * dt;
    for (let i = 0; i < 8 && this.travelled(this.phase(this.time)) > far; i++)
      this.time = from + (this.time - from) * 0.92;
  }

  /** How far the weapon's end has come by a phase of the clip (m, as recorded). */
  private travelled(phase: number): number {
    const { spec, seconds, frames, travel } = this.clip!.clip;
    const at = (phaseSeconds(spec, phase) / seconds) * (frames - 1);
    const i = Math.min(frames - 2, Math.floor(at));
    return travel![i]! + (travel![i + 1]! - travel![i]!) * (at - i);
  }

  /** How evenly the way to the target is gone (0..1), see `HAS_TIME`. */
  private get even(): number {
    return this.follows && this.clip?.clip.travel ? Math.max(0, 1 - this.entry / HAS_TIME) : 0;
  }

  /** The phase at which the weapon's end has gone `u` of its way from the entry to the target. */
  private phaseAlong(u: number): number {
    const from = this.travelled(this.entry);
    const w = u < SETS_OFF ? (u * u) / (2 * SETS_OFF) : u - SETS_OFF / 2;
    const v = w / (1 - SETS_OFF / 2);
    const want = from + (this.travelled(1) - from) * (v + GATHERS * (v * v - v));
    let low = this.entry;
    let high = 1;
    for (let i = 0; i < 12; i++) {
      const mid = (low + high) / 2;
      if (this.travelled(mid) < want) low = mid;
      else high = mid;
    }
    return u >= 1 ? 1 : (low + high) / 2;
  }

  private phase(t: number): number {
    const { windup: w, contact: c } = this;
    const k = t < c ? this.even : 0;
    if (k <= 0) return this.phaseOf(t);
    const start = this.entry * w;
    const along = this.phaseAlong(Math.max(0, (t - start) / (c - start)));
    return this.phaseOf(t) * (1 - k) + along * k;
  }

  private phaseOf(t: number): number {
    const { windup: w, active: a, recovery: r, contact: c } = this;
    // The swing's contact pose falls on the tick that hits.
    if (t < c) {
      const { loaded } = this;
      return t < loaded
        ? this.outset + ((LOADED - this.outset) * t) / loaded
        : LOADED +
            (1 - LOADED) * even((t - loaded) / (c - loaded), this.clip!.clip.spec.early ?? 0);
    }
    // (However late it lands, the weapon takes its time through: it whipped round.)
    const tears = this.drags && this.landed;
    const most = tears ? DRAGS : THROUGH;
    const through = Math.max(w + a, Math.min(c + most, w + a + r / 2));
    if (t < through) {
      const u = (t - c) / (through - c);
      return 1 + (tears ? u ** TEARS_LOOSE : u);
    }
    if (t < w + a + r) return 2 + (t - through) / (w + a + r - through);
    return Math.min(4, 3 + (t - this.length) / this.settleLength);
  }

  /**
   * Walking legs under a swing still have to bring the body to where the blow lands from, or the
   * weapon stops short of what it hits. Rather than the swing's own path, which no walk can follow,
   * the body gets ahead by what the blow needs, in time for it, and falls back afterwards. Returns
   * how much faster the legs step for it (m/s). Call once a frame, after `update`. `drawn` is false
   * for a blow that something else poses (`blow-body.ts`): it goes ahead likewise, but is not held
   * back for where the recorded one lands from, half a metre behind its own feet.
   */
  lead(dt: number, drawn = true): number {
    if (dt <= 0) return 0;
    this.goFurther(dt);
    let want = 0;
    let rate = LEAD_BACK;
    if (this.clip && this.legs < 0.5 && !this.settling) {
      const left = this.contact - this.time;
      if (this.time < this.windup + this.active) {
        want = this.target ? this.contactAhead() - this.walkAhead + LEAD_OVER : this.ahead;
        want = Math.max(drawn ? -LEAD_MOST : 0, Math.min(LEAD_MOST, want));
        rate = Math.min(
          this.remote ? LEAD_THEIRS : LEAD_FASTEST,
          Math.abs(want - this.ahead) / Math.max(dt, left),
        );
      }
    }
    const was = this.ahead;
    const step = rate * dt;
    this.ahead += Math.max(-step, Math.min(step, want - was));
    return (this.ahead - was) / dt;
  }

  /**
   * Someone else's blow at a target drawn further on than the longest lunge reaches: the whole body
   * goes the rest of the way, and comes back slowly.
   */
  private goFurther(dt: number): void {
    const { target } = this;
    const metre = target?.metre ?? this.metre;
    this.metre = metre;
    let want = 0;
    let rate = FURTHER_BACK * metre;
    this.gives = FURTHER_FASTEST * metre * dt;
    if (this.clip && this.remote && this.legs < 0.5 && this.time < this.windup + this.active) {
      want = target && !this.settling ? Math.min(FURTHER * metre, this.beyond(target)) : 0;
      const left = this.contact - this.time;
      if (left <= 0) want = Math.min(want, this.further);
      else {
        if (target) {
          const drawn = (this.time - this.loaded) / ((this.contact - this.loaded) * FURTHER_EASES);
          const early = this.time < this.loaded * FURTHER_EARLY ? FURTHER_FIRST : 0;
          rate = FURTHER_FASTEST * metre * Math.min(1, Math.max(early, drawn));
        }
        // No sooner than it must: until then the gap closes by itself.
        if ((want - this.further) * LATE < left * rate) want = Math.min(want, this.further);
      }
    }
    this.further += Math.max(-rate * dt, Math.min(rate * dt, want - this.further));
  }

  /** How much nearer someone else's attack may still get to its target before it lands (m). */
  private get closing(): number {
    if (!this.remote || !this.clip) return 0;
    return Math.min(CLOSES, this.pace) * Math.max(0, this.contact - this.time);
  }

  /** How far past the reach of this swing's longest lunge the target is (m). */
  private beyond(t: SwingTarget): number {
    const touches = this.touchesFor(t);
    let most = 0;
    // (0: that step of the blend touches nobody, at any distance.)
    for (let i = 0; i < touches.length; i++) most = Math.max(most, touches[i]!);
    return most > 0 ? Math.max(0, t.distance - most) : 0;
  }

  /** It has a target it is going to land on, or has landed on. */
  get aimed(): boolean {
    return this.clip !== null && !this.settling && this.target !== null;
  }

  /** How far ahead the swing has the hips as it lands (m). */
  private contactAhead(): number {
    const { clip, moved } = this.clip!;
    const at = (phaseSeconds(clip.spec, 1) / clip.seconds) * (clip.frames - 1);
    const f = Math.min(clip.frames - 2, Math.floor(at));
    const u = Math.min(1, at - f);
    const a = f * moved.length * 3;
    const b = a + moved.length * 3;
    const w = this.reach;
    v.set(
      place(clip, a, b, u, w),
      place(clip, a + 1, b + 1, u, w),
      place(clip, a + 2, b + 2, u, w),
    );
    return v.dot(this.front) * this.scale;
  }

  /** Put the hips where `lead` has got to; for every frame, a swing playing or not. */
  carry(): void {
    if (!this.hips) return;
    this.walkAhead = this.hips.position.dot(this.front) * this.scale;
    const share = this.clip ? 1 - this.legs : 1;
    if (this.ahead === 0) return;
    // The thighs hang from the same frame as the hips on this skeleton, not from the hips.
    for (let i = 0; i < this.carried.length; i++)
      this.carried[i]!.position.addScaledVector(this.front, (this.ahead * share) / this.scale);
  }

  /** Whether `carryFurther` has anything to do. */
  get goesFurther(): boolean {
    return this.further > 0 || this.given > 0;
  }

  /**
   * Put the whole body where `goFurther` has got to, over `apply`; swing or not. No further than
   * `room` (m): one who strikes back leans well in front of the place they are aimed at.
   */
  carryFurther(room = Infinity): void {
    // The blow has landed: held back until now, it does not go on into whoever it struck.
    const most = this.clip && this.phase(this.time) >= 1 ? this.given : Infinity;
    const by = Math.min(this.further, most, Math.max(0, room)) - this.given;
    // (Landed, there is no hurry back: at the pace it came with, the trunk snapped upright.)
    const back = most < Infinity ? this.gives * GIVES_BACK : this.gives;
    this.given += Math.max(-back, Math.min(this.gives, by));
    for (let i = 0; i < this.carried.length; i++)
      this.carried[i]!.position.addScaledVector(this.front, this.given / this.scale);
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
    const w = this.reach;
    sample(clip, row + bound.hips, n, u, w, hipsSwing);
    for (let i = 0; i < n; i++) {
      const bone = bones[i]!;
      if (!lower[i]) sample(clip, row + i, n, u, w, bone.quaternion);
      else if (legs > 1e-3) {
        sample(clip, row + i, n, u, w, q);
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
    const stoop = this.bend === 0 ? 0 : this.stoop;
    if (Math.abs(stoop) > 1e-3) {
      // Down (or up) to the height the blow lands at: from the waist, and the arm further.
      q.setFromAxisAngle(this.side, stoop);
      hipsNow.copy(bones[bound.hips]!.quaternion);
      const abdomen = bones[bound.waist]!.quaternion;
      abdomen.premultiply(hipsNow).premultiply(q).premultiply(hipsNow.conjugate());
      if (this.arm) {
        // The arm's parent, in the frame the hips are posed in.
        hipsNow.identity();
        for (let b = this.arm.parent; b && b !== this.frame; b = b.parent)
          hipsNow.premultiply(b.quaternion);
        q.setFromAxisAngle(this.side, stoop * ARM_SHARE);
        const arm = this.arm.quaternion;
        arm.premultiply(hipsNow).premultiply(q).premultiply(hipsNow.conjugate());
      }
    }
    if (Math.abs(this.turn) > 1e-3) {
      // From the waist up towards the target: about the upright, written in the hips' own frame.
      q.setFromAxisAngle(this.up, this.turn);
      hipsNow.copy(bones[bound.hips]!.quaternion);
      const abdomen = bones[bound.waist]!.quaternion;
      abdomen.premultiply(hipsNow).premultiply(q).premultiply(hipsNow.conjugate());
    }
    const m = moved.length;
    if (legs > 1e-3) {
      for (let i = 0; i < m; i++) {
        const a = (f * m + i) * 3;
        const b = a + m * 3;
        v.set(
          place(clip, a, b, u, w),
          place(clip, a + 1, b + 1, u, w),
          place(clip, a + 2, b + 2, u, w),
        );
        moved[i]!.position.lerp(v, legs);
      }
    }
  }
}
