/**
 * A body that strikes with a stick, from the feet up (#310). It replaces a recording that was bent
 * onto its target by one correction after another.
 *
 * What the body does is a handful of numbers (`blow-plan.ts`), each with a speed. Every frame each
 * goes on along the one cubic that leads from where it is, at the speed it has, to where the blow
 * needs it, when it needs it. So nothing can jump between blows: a new one, another target or a
 * later hit only changes where the way ends. The feet stand in the world and step; hips, chest,
 * arm and stick are placed over them in that order, the target part of the plan from the start.
 *
 * Allocates nothing per frame.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import { type BlowPlan, CHANNELS, type Channel, PLANS, type Pose, READY, TURNS } from './blow-plan';
import type { BodySkin } from './body-skin';
import type { GripFrame } from './grip';
import { aimBone, setWorldRotation, solveTwoBone } from './ik';
import type { LegRig } from './leg-rig';
import { type Arm, bringWrist, type Trunk } from './arm-stop';

const N = CHANNELS.length;
const D = Math.PI / 180;
const at = (c: Channel): number => CHANNELS.indexOf(c);
const HIPS = at('hips');
const AHEAD = at('ahead');
const ASIDE = at('aside');
const DOWN = at('down');
const CHEST = at('chest');
const LEAN = at('lean');
const TILT = at('tilt');
const ARM = at('armRound');
const ARM_UP = at('armUp');
const ARM_OUT = at('armOut');
const STICK = at('stickRound');
const STICK_UP = at('stickUp');
const LEFT = at('leftRound');
const LEFT_UP = at('leftUp');
const LEFT_OUT = at('leftOut');

const row = (p: Partial<Pose>): Float64Array =>
  Float64Array.from(CHANNELS, (c) => (p[c] ?? 0) * (TURNS.has(c) ? D : 1));
const READY_ROW = row(READY);
interface Row {
  readonly load: Float64Array;
  readonly lands: Float64Array;
  readonly speed: Float64Array;
  readonly past: Float64Array;
  readonly plan: BlowPlan;
}
const ROWS = new Map<string, Row>(
  Object.entries(PLANS).map(([name, plan]) => [
    name,
    {
      plan,
      load: row(plan.load),
      lands: row(plan.lands),
      speed: row(plan.speed),
      past: row(plan.past),
    },
  ]),
);

/** Of the time to a blow, at most this share is the strike itself. */
const STRIKES = 0.62;
/** The stick's end is drawn back no faster than this (m/s), and no less than this share of the way. */
const DRAWS_AT = 12;
const LEAST_DRAWN = 0.2;
/** So near to drawn back (s) it already turns into the strike: whom it is at has moved meanwhile. */
const TURNS_IN = 0.03;
/** From less far back the strike is shorter, down to this share of it. */
const QUICKEST = 0.55;
/** A blow keeps this much of its speed as it comes off what it hit. */
const KEEPS = 0.3;
/** It is back on guard so long after it has gone through (s), and stays there so long. */
const COMES_BACK = 0.42;
const STAYS = 2.4;
/** Standing ready, the weight goes over from one foot to the other in so long (s). */
const SHIFTS = 0.62;
/** Where along the stick it lands (m short of its end), and from a person's bones to their skin (m). */
const LOOKS = 3;
/** This long before it lands (s) it finds out how wide they are, at so many places along the stick, up to so much (m). */
const FEELS = 0.09;
const FEELERS = 9;
const WIDEST = 0.18;
/** They go on moving in the same picture: this near is on it (m). */
const CLOSE = 0.03;
/** Across, it meets their side this much before the middle of it (m). */
const NEARER = 0.04;
/** An arm stretched right out gives this much more than one at ease (m). */
const EASES = 0.06;
const SHORT_OF_END = 0.05;
const FLESH = 0.175;
/** A blow from above lands this much higher (m). */
const ABOVE = 0.14;
/** ... and this far to the right of the neck (m). */
const BESIDE = 0.12;
/** The wrist's angle between arm and stick as a blow lands (rad). */
const WRIST = 30 * D;
/** The arm reaches between these shares of its length as it lands. */
const NEAREST = 0.64;
const FURTHEST = 0.975;
/** The hips go this far ahead of the place the sim has the body at, for a far target (m). */
const HIPS_MOST = 0.42;
const HIPS_LEAST = -0.2;
/** From the hips to the front foot and the back one, and to their sides (m). */
const FRONT = 0.27;
const BACK = -0.27;
const WIDE = 0.13;
const STRIDES = 0;
/** Through several it goes round this fast (rad/s), so far past the last of them (rad), and keeps this much of its speed. */
const ROUND = 11;
const PAST = 0.3;
const SWEEPS = 0.45;
/** The arm is out this far then (a share of its length). */
const STRETCHED = 0.95;
/** The arm goes round no further than this from the chest: to its own side, and across it (rad). */
const ARM_BACK = -100 * D;
const ARM_ACROSS = 68 * D;
/** It is already on its way back to guard as it has gone through: this much of the mean speed there. */
const FLOWS = 1.1;

/** How the soles stand (rad outward): the front one, the back one. */
const FRONT_TOE = 6 * D;
const BACK_TOE = 38 * D;
/** The chest turns this far against them (rad). */
const TWIST = 47 * D;
/** ... turned this share of the way to whom it strikes. */
const STEPS_ROUND = 0.6;
/** A step takes so long (s), and lifts the foot so high (m). */
const STEP = 0.17;
const LIFT = 0.075;
/** With this long to go (s) the foot in front goes back under the body, for the other to come through. */
const GATHERS = 0.12;
/** A foot further than this from where it should stand steps there (m). */
const OFF = 0.13;
/** Past this far behind the hips a foot cannot wait for the other one (m). */
const TRAILS = 0.62;

/** Sent elsewhere in mid-step, it takes the time this speed needs; and comes up and down at this (m/s). */
const STEPS_AT = 4;
const LIFTS_AT = 2.4;
/** The hips are thrown into a blow no faster than this from where they are (m/s, on the whole). */
const THROWN_AT = 2.2;

const UP = new Vector3(0, 1, 0);
const here = new Vector3();
const v = new Vector3();
const w = new Vector3();
const shoulder = new Vector3();
const elbow = new Vector3();
const wrist = new Vector3();
const hand = new Vector3();
const palm = new Vector3();
const pole = new Vector3();
const end = new Vector3();
const way = new Vector3();
const low = new Vector3();
const high = new Vector3();
const aim = new Vector3();
const rootTurn = new Quaternion();
const q = new Quaternion();
const p = new Quaternion();
const turned = new Quaternion();
const hipsTurn = new Quaternion();
const chestTurn = new Quaternion();
const LEFTWARD = new Vector3(-1, 0, 0);
const AHEADWARD = new Vector3(0, 0, -1);

/** `u` of the way along the cubic from `a` at speed `m` to rest at `b`, `t` s off; and its speed there. */
function onward(a: number, m: number, b: number, t: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return a * (2 * u3 - 3 * u2 + 1) + m * t * (u3 - 2 * u2 + u) + b * (3 * u2 - 2 * u3);
}
function onwardSpeed(a: number, m: number, b: number, t: number, u: number): number {
  return ((a - b) * (6 * u * u - 6 * u)) / t + m * (3 * u * u - 4 * u + 1);
}

/** Hips within this of where they stand (m): upright. */
const UPRIGHT = 0.15;

/** For somebody a metre lower the hips go down this far (m), and the back bends (rad). */
const KNEELS = 0.26;
const STOOPS = 42 * D;

/** With so long to go (s) nothing takes a blow away any more: the picture it lands in is shown. */
const LANDS_NEXT = 0.045;

/** This near to landing it has landed (s), at nobody. */
const AS_GOOD_AS = 0.004;
/** Struck in a blow of its own, the body gives under it, and hand and stick are back on their way in so long (s). */
const STEADIES = 0.07;

/** The hand rolls about the stick no faster than this (rad/s). */
const ROLLS_AT = 14;

/** What the clock says of the blow drawn (`SwingLayer`). */
export interface BlowClock {
  /** Tells one blow from the next. */
  readonly id: number;
  readonly motion: string;
  /** Until it lands, after this frame (s); 0: it has. */
  readonly left: number;
  /** It is on the target, and waits there for the word that it has hit. */
  readonly holds: boolean;
  /** Whom it is at, and how far off that is drawn (m); null: nothing. */
  readonly at: { distance: number; bearing: number; height?: number; onward?: number } | null;
  /** Somebody else it hits stands this far round to the left (rad), and has yet to be touched. */
  readonly due?: number | undefined;
  readonly trunk: Trunk | null;
}

export interface BlowBones {
  readonly hips: Object3D;
  /** From the lowest over the hips to the one the shoulders hang from. */
  readonly spine: readonly Object3D[];
  readonly neck: Object3D;
  readonly head: Object3D;
  readonly right: Arm;
  readonly left: Arm;
}

/** A way to point, from an angle round (+ left) and up, in the frame of `turn`. */
function points(round: number, up: number, turn: Quaternion, out: Vector3): Vector3 {
  const c = Math.cos(up);
  return out.set(-Math.sin(round) * c, Math.sin(up), -Math.cos(round) * c).applyQuaternion(turn);
}

export class BlowBody {
  private readonly root: Object3D;
  private readonly rig: LegRig;
  private readonly bones: BlowBones;
  private readonly grip: GripFrame;
  /** Each channel, its speed, and where it is going. */
  private readonly x = new Float64Array(N);
  private readonly dx = new Float64Array(N);
  private readonly to = new Float64Array(N);
  private readonly speed = new Float64Array(N);
  private readonly lands = new Float64Array(N);
  /** Standing in the idle, in the root's frame: hips, spine, neck and head; the soles. */
  private readonly stands: Quaternion[] = [];
  private readonly soles: Quaternion[] = [];
  private readonly hipsAt = new Vector3();
  private readonly ankle = [0, 0];
  /** The arms' own rotations stretched out ahead: what they are turned from. */
  private readonly arms: Quaternion[] = [];
  private readonly reach: number;
  private row: Row | null = null;
  private id = Number.NaN;
  /** Since it landed (s of the body's time); below 0: it has yet to. */
  private since = Infinity;
  /** 0: not this body's to pose .. 1. */
  private on = false;
  private legs = 0;
  /** Where each foot stands (world), which way it points, and its step. */
  private readonly feet = [new Vector3(), new Vector3()] as const;
  private readonly goes = [new Vector3(), new Vector3()] as const;
  private readonly yaw = new Float64Array(2);
  private readonly turns = new Float64Array(2);
  /** How long until it stands again (s; below 0: it does), and how long the step takes. */
  private readonly stepping = new Float64Array([-1, -1]);
  private readonly takes = new Float64Array(2);
  private front: 0 | 1 = 0;
  private stood = false;

  constructor(root: Object3D, rig: LegRig, bones: BlowBones, grip: GripFrame) {
    this.root = root;
    this.rig = rig;
    this.bones = bones;
    this.grip = grip;
    root.updateWorldMatrix(true, true);
    root.getWorldQuaternion(rootTurn).invert();
    const own = (o: Object3D) => o.getWorldQuaternion(new Quaternion()).premultiply(rootTurn);
    this.stands = [bones.hips, ...bones.spine, bones.neck, bones.head].map(own);
    this.soles = rig.legs.map((l) => own(l[2]));
    root.getWorldPosition(here);
    bones.hips.getWorldPosition(this.hipsAt).sub(here).applyQuaternion(rootTurn);
    rig.legs.forEach((l, i) => (this.ankle[i] = l[2].getWorldPosition(v).y - here.y));
    const kept = [bones.right, bones.left].flat().map((b) => b.quaternion.clone());
    const [s, e, h] = bones.right;
    this.reach =
      s.getWorldPosition(new Vector3()).distanceTo(e.getWorldPosition(v)) +
      v.distanceTo(h.getWorldPosition(w));
    root.getWorldQuaternion(rootTurn);
    for (const [k, arm] of [bones.right, bones.left].entries()) {
      points((k === 0 ? -25 : 25) * D, -35 * D, rootTurn, way);
      for (const i of [0, 1] as const) {
        arm[i].getWorldPosition(v);
        arm[i + 1]!.getWorldPosition(w);
        aimBone(arm[i], v, w, end.copy(v).add(way));
      }
      for (const b of arm) this.arms.push(b.quaternion.clone());
    }
    [bones.right, bones.left].flat().forEach((b, i) => b.quaternion.copy(kept[i]!));
    root.updateWorldMatrix(true, true);
    this.x.set(READY_ROW);
  }

  static knows(motion: string): boolean {
    return ROWS.has(motion);
  }

  /** A blow it can draw, and has not begun. */
  isNew(clock: { readonly id: number; readonly motion: string }): boolean {
    return clock.id !== this.id && ROWS.has(clock.motion);
  }

  /** It poses the body. */
  get active(): boolean {
    return this.on;
  }

  /** The next picture is the one it lands in. */
  get landsNext(): boolean {
    return this.on && this.since < 0 && this.left < LANDS_NEXT;
  }

  /** It stood over its feet as this blow took it over, not thrown back or bent by one it took. */
  wasUpright = true;

  /** The share of the legs it has. */
  get legWeight(): number {
    return this.on ? this.legs : 0;
  }

  /** Something else has the body: the next blow begins from wherever it is then. */
  drop(): void {
    this.on = false;
    this.row = null;
    this.since = Infinity;
  }

  /**
   * Once a frame, over what the animations have posed. `dt`: the body's time (0 in a hit pause);
   * `real`: the world's; `walks`: how much of the legs is a walk's; `pace`: how fast it closes in
   * (m/s). Returns true on the frame it takes the body over.
   */
  update(clock: BlowClock | null, dt: number, real: number, walks: number, pace: number): boolean {
    let began = false;
    if (clock && clock.id !== this.id) {
      this.id = clock.id;
      this.row = ROWS.get(clock.motion) ?? null;
      this.since = -1;
      this.loaded = false;
      this.strikes = -1;
      this.felt = false;
      this.wide = 0;
      this.hipsFrom = this.x[AHEAD]!;
      this.left = Infinity;
      this.round = 0;
      if (this.row) {
        this.through = this.row.plan.through;
        this.past.set(this.row.past);
      }
      this.leaves = Math.max(0.02, clock.left + dt);
      this.hipsGo = THROWN_AT * this.leaves;
      if (!this.on) {
        began = true;
        this.off.set(0, 0, 0);
      }
      this.on = this.row !== null;
    }
    if (!this.on) return false;
    this.legs = began ? 1 - walks : this.legs + (1 - walks - this.legs) * Math.min(1, 12 * dt);
    this.root.getWorldQuaternion(rootTurn);
    this.root.getWorldPosition(here);
    const coming = this.since < 0;
    if (clock && this.row) this.goTo(clock, dt, pace);
    else if (this.since < 0) this.since = this.through = this.row!.plan.through;
    const landsNow = coming && this.since >= 0;
    // (On the frame it lands it stays there: that is the one that shows it.)
    if (this.since >= 0 && !landsNow && !clock?.holds) {
      if (clock) this.goesRound(clock.due);
      this.comeBack(dt);
    }
    if (this.since > COMES_BACK + STAYS) {
      this.drop();
      return false;
    }
    this.walkFeet(dt, clock?.left ?? 0, pace);
    this.live(dt);
    this.time = dt;
    this.write();
    if (this.since < 0) this.reckon();
    else if (landsNow && clock?.at) {
      // The picture that shows it is exact: what is left between reckoned and drawn goes in here.
      this.felt = false;
      for (let i = 0; i < LOOKS; i++) {
        this.reckon();
        this.meets(clock, pace);
        this.x.set(this.lands);
        this.shown.set(this.x);
        this.time = 0;
        this.write();
      }
      this.goesRound(clock.at.onward);
    }
    return began;
  }

  /** On the way to the blow: `clock.left` s from now it lands. */
  private goTo(clock: BlowClock, dt: number, pace: number): void {
    const { row, to, speed } = this;
    if (this.since >= 0) return;
    const { load, plan } = row!;
    this.meets(clock, pace);
    // At nobody there is nothing to wait for: a late word from the authority does not hold it up.
    const soon = Math.min(clock.left, this.left - dt);
    const lands = clock.at ? clock.left : soon < AS_GOOD_AS ? 0 : soon;
    // (It lands between two pictures, and is already through in this one.)
    const over = clock.at || lands > 0 ? 0 : Math.max(0, Math.min(dt, dt - this.left));
    this.left = lands;
    let left = lands + dt - over;
    let step = lands > 0 ? dt : left;
    if (this.strikes < 0) {
      const longest = Math.min(plan.strike, left * STRIKES);
      this.draws = this.drawnBack(load, left, longest);
      this.strikes = longest * (QUICKEST + (1 - QUICKEST) * this.draws);
    }
    const strike = this.strikes;
    if (left - strike > TURNS_IN && !this.loaded) {
      const t = left - strike;
      for (let i = 0; i < N; i++) {
        // (With little time it is not drawn back as far.)
        to[i] = this.lands[i]! + (load[i]! - this.lands[i]!) * this.draws;
        speed[i] = (0.5 * (this.lands[i]! - to[i]!)) / Math.max(0.05, strike);
      }
      const most = this.hipsGo * (1 - this.strikes / this.leaves);
      to[AHEAD] = Math.max(this.hipsFrom - most, Math.min(this.hipsFrom + most, to[AHEAD]!));
      const go = Math.min(step, t);
      this.along(go, t);
      step -= go;
      left -= go;
      if (go >= t - TURNS_IN) this.loaded = true;
    } else this.loaded = true;
    if (step > 0) {
      to.set(this.lands);
      speed.set(row!.speed);
      this.along(Math.min(step, left), left);
    }
    if (lands <= 0) {
      this.loaded = false;
      this.since = 0;
      if (clock.at) for (let i = 0; i < N; i++) this.dx[i]! *= KEEPS;
      else if (over > 0) this.comeBack(over);
    }
  }
  private loaded = false;
  /** Until it lands (s), as it was reckoned last. */
  private left = Infinity;
  /** Where it goes through to, and how long after it lands (s). */
  private readonly past = new Float64Array(N);
  private through = 0;
  /** How far round it goes from the first it hit (rad). */
  private round = 0;

  /** It goes on round to somebody `at` (rad to the left) who stands further on in its way. */
  private goesRound(at: number | undefined): void {
    if (at === undefined || this.since < 0) return;
    const { past, lands } = this;
    const comes = Math.sign(this.row!.speed[STICK]!);
    const by = Math.atan2(Math.sin(at - this.faces), Math.cos(at - this.faces)) + comes * PAST;
    if (comes === 0 || by * comes <= PAST || by * comes <= this.round * comes) return;
    const before = this.round;
    this.round = by;
    if (before === 0) for (let i = 0; i < N; i++) this.dx[i]! *= SWEEPS / KEEPS;
    // As it touched the first, turned about the upright: the chest as far as the feet let it, the
    // arm the rest; and the stick straight out from it, no longer after it.
    past.set(lands);
    const feet = this.turnedFeet();
    const chest = Math.max(feet - TWIST, Math.min(feet + TWIST, lands[CHEST]! + by));
    past[CHEST] = chest;
    past[HIPS]! += (chest - lands[CHEST]!) * 0.6;
    const arm = lands[ARM]! + by - (chest - lands[CHEST]!);
    past[ARM] = Math.max(ARM_BACK, Math.min(ARM_ACROSS, arm));
    past[STICK] = arm + comes * 0.2;
    past[ARM_OUT] = Math.max(lands[ARM_OUT]!, STRETCHED);
    this.through = Math.max(
      before === 0 ? 0 : this.through,
      this.since + Math.abs(by - before) / ROUND,
    );
  }
  /** How long the strike itself takes (s; below 0: not settled yet). */
  private strikes = -1;
  /** Where the hips were as the blow began, and how far from there they get by the time it lands (m). */
  private hipsFrom = 0;
  private hipsGo = 0;
  /** How long it had to go as it began (s). */
  private leaves = 1;
  /** How far of the whole way it is drawn back. */
  private draws = 1;
  /** Which way whom it strikes stands (rad): the feet step round to it. */
  private faces = 0;

  /** How far back there is time to draw it (a share), `left` s before it lands. */
  private drawnBack(load: Float64Array, left: number, longest: number): number {
    const { x, lands, to } = this;
    this.tipOf(x, end);
    let k = 1;
    for (; k > LEAST_DRAWN; k -= 0.05) {
      const t = left - longest * (QUICKEST + (1 - QUICKEST) * k);
      for (let i = 0; i < N; i++) to[i] = lands[i]! + (load[i]! - lands[i]!) * k;
      this.tipOf(to, hand);
      // (Round, not straight there.)
      for (let i = 0; i < N; i++) to[i] = (to[i]! + x[i]!) / 2;
      this.tipOf(to, wrist);
      if (wrist.distanceTo(end) + wrist.distanceTo(hand) < DRAWS_AT * t) break;
    }
    return k;
  }

  /** Where the stick's end is by these numbers, near enough: from between the shoulders (m). */
  private tipOf(row: Float64Array, out: Vector3): Vector3 {
    q.setFromAxisAngle(UP, row[CHEST]!);
    points(row[ARM]!, row[ARM_UP]!, q, out).multiplyScalar(row[ARM_OUT]! * this.reach);
    out.addScaledVector(points(row[STICK]!, row[STICK_UP]!, q, way), this.length);
    return out.add(way.set(0.19, 0, -row[AHEAD]!).applyQuaternion(q));
  }

  /** Through what it hit, and back on guard. */
  private comeBack(dt: number): void {
    const { past, through, speed, to } = this;
    let step = dt;
    if (this.since < through) {
      to.set(past);
      for (let i = 0; i < N; i++) speed[i] = ((READY_ROW[i]! - past[i]!) * FLOWS) / COMES_BACK;
      const t = through - this.since;
      const go = Math.min(step, t);
      this.along(go, t);
      this.since += go;
      step -= go;
    }
    if (step <= 0) return;
    this.faces *= Math.exp(-6 * dt);
    to.set(READY_ROW);
    speed.fill(0);
    const t = through + COMES_BACK - this.since;
    if (t > 1e-3) this.along(Math.min(step, t), t);
    this.since += step;
  }

  /** Every channel `step` s on along its cubic to `to` at `speed`, `t` s off. */
  private along(step: number, t: number): void {
    if (step <= 0) return;
    const { x, dx, to, speed } = this;
    if (this.legs > 0.5) {
      // The chest goes no further round than the feet under it allow.
      const feet = this.turnedFeet();
      const chest = Math.max(feet - TWIST, Math.min(feet + TWIST, to[CHEST]!));
      if (chest !== to[CHEST]) speed[CHEST]! *= 0.3;
      to[CHEST] = chest;
    }
    const u = Math.min(1, step / t);
    const u2 = u * u;
    const u3 = u2 * u;
    for (let i = 0; i < N; i++) {
      const a = x[i]!;
      const b = to[i]!;
      const m = dx[i]! * t;
      const n = speed[i]! * t;
      x[i] =
        a * (2 * u3 - 3 * u2 + 1) + m * (u3 - 2 * u2 + u) + b * (3 * u2 - 2 * u3) + n * (u3 - u2);
      dx[i] = ((a - b) * (6 * u2 - 6 * u) + m * (3 * u2 - 4 * u + 1) + n * (3 * u2 - 2 * u)) / t;
    }
  }

  /** Where the body has to be for the stick to be on the target as it lands, to `lands`. */
  private meets(clock: BlowClock, pace: number): void {
    const { lands, row } = this;
    lands.set(row!.lands);
    if (!clock.at) return;
    // The target from the root, in its frame (x right, z back).
    const { trunk } = clock;
    if (trunk) {
      low.setFromMatrixPosition(trunk.hips.matrixWorld);
      high.setFromMatrixPosition(trunk.head.matrixWorld);
      aim.copy(low).lerp(high, 0.72).sub(here).applyQuaternion(q.copy(rootTurn).invert());
    } else {
      const { distance, bearing } = clock.at;
      aim.set(-Math.sin(bearing) * distance, 1.25, -Math.cos(bearing) * distance);
    }
    aim.y = Math.min(this.hipsAt.y + 0.62, Math.max(this.hipsAt.y - 0.25, aim.y));
    // A dog, or somebody a step below: knees and back take it down to them.
    const { height } = clock.at;
    if (height !== undefined) {
      aim.y = height;
      const deep = Math.min(1, Math.max(0, this.hipsAt.y + 0.2 - height));
      lands[DOWN]! += KNEELS * deep;
      lands[LEAN]! += STOOPS * deep;
    }
    // The sim still carries the body on until then.
    const flat = Math.hypot(aim.x, aim.z);
    const closes = Math.max(0, Math.min(flat - 0.7, pace * clock.left));
    const d = Math.max(0.35, flat - closes);
    const round = Math.max(-0.9, Math.min(0.9, Math.atan2(-aim.x, -aim.z)));
    this.faces = round;
    lands[CHEST]! += round * 0.75;
    lands[HIPS]! += round * 0.5;
    // Across, the stick's side meets their flank; from above, it comes down on the shoulder.
    const comes = Math.sign(row!.speed[STICK]!);
    if (comes === 0 && height === undefined) aim.y = Math.min(this.hipsAt.y + 0.62, aim.y + ABOVE);
    // The hips take up what an arm at ease does not reach.
    let s = this.length - SHORT_OF_END;
    const ease = Math.sqrt(
      (0.84 * this.reach) ** 2 + s * s + 2 * 0.84 * this.reach * s * Math.cos(WRIST),
    );
    const { hipsFrom, hipsGo } = this;
    let near = d - (comes === 0 ? 0.13 : NEARER);
    let flank = comes === 0 ? BESIDE : comes * (FLESH + this.wide);
    const ahead = Math.max(HIPS_LEAST, Math.min(HIPS_MOST, near - 0.16 - ease));
    lands[AHEAD] = Math.max(hipsFrom - hipsGo, Math.min(hipsFrom + hipsGo, ahead));
    // Too far for that: it is the end of the stick that catches them, on the near side.
    const lacks = near - 0.16 - ease - lands[AHEAD]! - EASES;
    if (lacks > 0) {
      const k = Math.min(1, lacks / (SHORT_OF_END + FLESH));
      s += (SHORT_OF_END - 0.02) * k;
      near -= (comes === 0 ? 0.06 : FLESH + 0.03) * k;
      flank *= Math.sqrt(1 - k * k);
    }
    this.lies = s;
    // The shoulder then, near enough: over the hips, turned with the chest, bent forward.
    const c = lands[CHEST]!;
    const bent = Math.sin(lands[LEAN]!) * 0.45;
    const sx = Math.cos(c) * 0.19 - Math.sin(c) * bent;
    const sz = Math.sin(c) * 0.19 + Math.cos(c) * bent + lands[AHEAD]!;
    const sy = this.hipsAt.y + 0.5 - lands[DOWN]!;
    // From the shoulder to where it lands: right, up, ahead.
    const { off } = this;
    const px = -Math.sin(round) * near + Math.cos(round) * flank - sx - off.x;
    const pz = Math.cos(round) * near + Math.sin(round) * flank - sz + off.z;
    const py = aim.y - sy - off.y;
    const far = Math.hypot(px, py, pz);
    // Arm, stick and that way make a triangle, the wrist bent back against the blow.
    const long = Math.max(NEAREST * this.reach, Math.min(FURTHEST * this.reach, this.arm(far, s)));
    const cos = (long * long + far * far - s * s) / (2 * long * far || 1);
    const bend = Math.acos(Math.max(-1, Math.min(1, cos)));
    const cosIn = (s * s + far * far - long * long) / (2 * s * far || 1);
    const back = Math.acos(Math.max(-1, Math.min(1, cosIn)));
    const line = Math.atan2(-px, pz) - c;
    const up = Math.asin(Math.max(-1, Math.min(1, py / (far || 1))));
    lands[ARM_OUT] = long / this.reach;
    if (comes !== 0) {
      // The arm leads and the stick comes after: from the right the arm is further left.
      lands[ARM] = line + bend * comes;
      lands[ARM_UP] = up;
      lands[STICK] = line - back * comes;
      lands[STICK_UP] = up;
    } else {
      lands[ARM] = line;
      lands[ARM_UP] = up - bend;
      lands[STICK] = line;
      lands[STICK_UP] = up + back;
    }
    if (!this.felt && clock.left < FEELS && trunk?.skin) {
      this.felt = true;
      if (comes !== 0) this.feel(trunk.skin, near, flank, comes, round, s);
    }
  }

  /** How much further out than a trunk's side the stick meets them: an arm hangs there, or a coat (m). */
  private wide = 0;
  private felt = false;
  /** Lays the stick along their skin as it is to land, and out from it until it is on it, not in it. */
  private feel(
    skin: BodySkin,
    near: number,
    flank: number,
    comes: number,
    round: number,
    s: number,
  ): void {
    skin.pose();
    // (Much as it lay last: the way it points hardly turns with where it lies.)
    q.setFromAxisAngle(UP, this.lands[CHEST]!).premultiply(rootTurn);
    points(this.lands[STICK]!, this.lands[STICK_UP]!, q, way);
    for (; this.wide < WIDEST; this.wide += 0.02) {
      const f = flank + comes * this.wide;
      v.set(
        -Math.sin(round) * near + Math.cos(round) * f,
        aim.y,
        -Math.cos(round) * near - Math.sin(round) * f,
      );
      v.applyQuaternion(rootTurn).add(here);
      let inside = 0;
      for (let i = 0; i < FEELERS; i++) {
        end.copy(v).addScaledVector(way, this.length - s - (i * this.length * 0.75) / FEELERS);
        if (skin.holds(end, CLOSE)) inside++;
      }
      if (inside === 0) return;
    }
  }

  /** How far the stick is drawn from where these numbers reckon it (m, in the root's frame). */
  private readonly off = new Vector3();
  /** Where along the stick it lands (m from the fist). */
  private lies = 0.5;
  private reckon(): void {
    const { shown: x, off, bones } = this;
    const c = x[CHEST]!;
    const bent = Math.sin(x[LEAN]!) * 0.45;
    const s = this.lies;
    q.setFromAxisAngle(UP, c);
    points(x[ARM]!, x[ARM_UP]!, q, v).multiplyScalar(x[ARM_OUT]! * this.reach);
    v.addScaledVector(points(x[STICK]!, x[STICK_UP]!, q, way), s);
    v.x += Math.cos(c) * 0.19 - Math.sin(c) * bent;
    v.y += this.hipsAt.y + 0.5 - x[DOWN]!;
    v.z -= Math.sin(c) * 0.19 + Math.cos(c) * bent + x[AHEAD]!;
    const hand = bones.right[2];
    off.copy(this.grip.point).applyMatrix4(hand.matrixWorld);
    way.copy(this.grip.axis).transformDirection(hand.matrixWorld);
    off.addScaledVector(way, s).sub(here).applyQuaternion(p.copy(rootTurn).invert()).sub(v);
  }

  /** How long the arm is for the wrist at its angle and the stick on a target `far` away (m). */
  private arm(far: number, s: number): number {
    const c = s * Math.cos(WRIST);
    return -c + Math.sqrt(Math.max(0, c * c + far * far - s * s));
  }

  /** The stick's length past the fist (m). */
  length = 0.6;

  /** Take the body as it is drawn: every channel from the bones (its speed from the frame before). */
  take(): void {
    this.x.set(READY_ROW);
    this.dx.fill(0);
    this.loaded = false;
    const { bones, x } = this;
    this.root.getWorldQuaternion(rootTurn);
    p.copy(rootTurn).invert();
    const yawOf = (b: Object3D, stands: Quaternion): number => {
      b.getWorldQuaternion(q).premultiply(p).multiply(turned.copy(stands).invert());
      v.copy(AHEADWARD).applyQuaternion(q);
      return Math.atan2(-v.x, -v.z);
    };
    x[HIPS] = yawOf(bones.hips, this.stands[0]!);
    x[CHEST] = yawOf(bones.spine.at(-1)!, this.stands[bones.spine.length]!);
    x[LEAN] = Math.asin(Math.max(-1, Math.min(1, -v.y)));
    this.root.getWorldPosition(here);
    bones.hips.getWorldPosition(v).sub(here).applyQuaternion(p).sub(this.hipsAt);
    x[AHEAD] = -v.z;
    x[ASIDE] = v.x;
    x[DOWN] = -v.y;
    p.setFromAxisAngle(UP, -x[CHEST]!).multiply(turned.copy(rootTurn).invert());
    const arm = (a: Arm, round: number, up: number, out: number): void => {
      a[0].getWorldPosition(shoulder);
      a[2].getWorldPosition(wrist).sub(shoulder);
      x[out] = wrist.length() / this.reach;
      wrist.applyQuaternion(p).normalize();
      x[round] = Math.atan2(-wrist.x, -wrist.z);
      x[up] = Math.asin(wrist.y);
    };
    arm(bones.right, ARM, ARM_UP, ARM_OUT);
    arm(bones.left, LEFT, LEFT_UP, LEFT_OUT);
    v.copy(this.grip.axis).transformDirection(bones.right[2].matrixWorld).applyQuaternion(p);
    x[STICK] = Math.atan2(-v.x, -v.z);
    x[STICK_UP] = Math.asin(Math.max(-1, Math.min(1, v.y)));
    // Straight down or up, round says little: the way it is about to be drawn says it better.
    if (Math.abs(x[STICK_UP]!) > 1) {
      const sure = Math.max(0, (Math.PI / 2 - Math.abs(x[STICK_UP]!)) / 0.57);
      x[STICK] = -1.6 + (x[STICK]! + 1.6) * sure;
    }
    // (Behind it, the short way round is over the right shoulder.)
    if (x[STICK]! > 2) x[STICK]! -= 2 * Math.PI;
    if (x[ARM]! > 2) x[ARM]! -= 2 * Math.PI;
    this.wasUpright = Math.abs(x[AHEAD]!) < UPRIGHT && Math.abs(x[DOWN]!) < UPRIGHT;
    bones.right[2].getWorldQuaternion(this.fist).premultiply(q.copy(rootTurn).invert());
    this.stood = false;
  }

  /** The feet: which steps, and where it is on its way. */
  private walkFeet(dt: number, left: number, pace: number): void {
    const { feet, goes, stepping, takes, yaw, turns } = this;
    if (!this.stood || this.legs < 0.05) {
      for (let i = 0; i < 2; i++) {
        this.rig.legs[i]![2].getWorldPosition(feet[i]!);
        feet[i]!.y = here.y;
        yaw[i] = this.toe(i);
        stepping[i] = -1;
      }
      this.stood = true;
    }
    const going = this.since < 0;
    if (going) this.front = this.row!.plan.foot;
    else if (this.since > this.through + 0.1) this.front = 0;
    for (let k = 0; k < 2; k++) {
      // The one that comes through goes first.
      const i = (k === 0 ? this.front : 1 - this.front) as 0 | 1;
      if (stepping[i]! >= 0) continue;
      const other = stepping[1 - i]!;
      const lags = -this.aheadOf(feet[i]!);
      const free = other < 0 || ((going || lags > TRAILS) && other < 0.5 * takes[1 - i]!);
      if (!free) continue;
      this.spot(i, going ? pace * Math.min(left, STEP) : 0, v);
      const off = Math.hypot(v.x - feet[i]!.x, v.z - feet[i]!.z);
      if (off < OFF && Math.abs(this.toe(i) - yaw[i]!) < 0.6) continue;
      // The back foot stands until the blow is through, unless the body has left it behind.
      if (going && k === 1 && lags < TRAILS && left < GATHERS) continue;
      if (going && k === 0 && left > STEP) continue;
      takes[i] = going && k === 0 ? Math.max(0.1, Math.min(STEP, left + 0.02)) : STEP;
      stepping[i] = takes[i]!;
      goes[i]!.set(0, 0, 0);
      turns[i] = 0;
    }
    for (const i of [0, 1] as const) {
      if (stepping[i]! < 0) continue;
      if (dt <= 0) continue;
      const foot = feet[i]!;
      const speed = goes[i]!;
      this.spot(i, pace * Math.max(0, Math.min(left, stepping[i]!)), v);
      // Told to go elsewhere in the middle of a step, it goes on from where it is at the speed it has.
      const far = Math.hypot(v.x - foot.x, v.z - foot.z);
      const t = Math.max(stepping[i]!, far / STEPS_AT);
      takes[i] = Math.max(takes[i]!, t);
      // It is where it is to stand a little before its sole is.
      const over = Math.max(dt, t - 0.15 * takes[i]!);
      const u = Math.min(1, dt / over);
      const turn = this.toe(i) - yaw[i]!;
      const x = foot.x;
      const z = foot.z;
      foot.x = onward(x, speed.x, v.x, over, u);
      foot.z = onward(z, speed.z, v.z, over, u);
      speed.x = onwardSpeed(x, speed.x, v.x, over, u);
      speed.z = onwardSpeed(z, speed.z, v.z, over, u);
      const by = Math.atan2(Math.sin(turn), Math.cos(turn));
      yaw[i]! += onward(0, turns[i]!, by, over, u);
      turns[i] = onwardSpeed(0, turns[i]!, by, over, u);
      stepping[i] = t - dt;
      const high = LIFT * Math.sqrt(Math.sin((Math.PI * Math.max(0, stepping[i]!)) / takes[i]!));
      const was = foot.y - here.y;
      foot.y = here.y + Math.max(was - LIFTS_AT * dt, Math.min(was + LIFTS_AT * dt, high));
      if (stepping[i]! <= 1e-4) {
        stepping[i] = -1;
        foot.y = here.y;
      }
    }
  }

  /** Where foot `i` is to stand, the body having gone on by `further` (m), in the world. */
  private spot(i: 0 | 1, further: number, out: Vector3): void {
    // (The hips go into a blow after it: the foot that comes through lands further out.)
    const strides = this.since < 0 ? STRIDES : 0;
    const ahead = (i === this.front ? FRONT + strides : BACK) + this.to[AHEAD]! * 0.8 + further;
    out
      .set(i === 0 ? -WIDE : WIDE, 0, -ahead)
      .applyQuaternion(rootTurn)
      .add(here);
  }

  private aheadOf(foot: Vector3): number {
    way.copy(AHEADWARD).applyQuaternion(rootTurn);
    return v.copy(foot).sub(here).dot(way) - this.x[AHEAD]!;
  }

  /** Which way foot `i` points, in the world (rad). */
  private toe(i: number): number {
    way.copy(AHEADWARD).applyQuaternion(rootTurn);
    const face = Math.atan2(-way.x, -way.z);
    const out = i === this.front ? FRONT_TOE : BACK_TOE;
    return face + this.faces * STEPS_ROUND + (i === 0 ? out : -out);
  }

  /** How far the chest is turned against the feet (rad; tests). */
  get twist(): number {
    this.root.getWorldQuaternion(rootTurn);
    return this.x[CHEST]! - this.turnedFeet();
  }

  /** Which way the feet point, between them, from straight ahead (rad). */
  private turnedFeet(): number {
    way.copy(AHEADWARD).applyQuaternion(rootTurn);
    const by = (this.yaw[0]! + this.yaw[1]!) / 2 - Math.atan2(-way.x, -way.z);
    return Math.atan2(Math.sin(by), Math.cos(by));
  }

  /** On guard it never stands still: the weight goes from foot to foot, and arm and stick with it. */
  private live(dt: number): void {
    const ready = this.since - this.through - COMES_BACK * 0.6;
    const want = this.since >= 0 && ready > 0 ? 1 : 0;
    this.alive += Math.max(-6 * dt, Math.min(2.5 * dt, want - this.alive));
    this.beat = (this.beat + dt) % (2 * SHIFTS);
    const { x, shown, alive } = this;
    shown.set(x);
    if (alive <= 0) return;
    const w = alive * alive * (3 - 2 * alive);
    const side = Math.sin((this.beat * Math.PI) / SHIFTS);
    const bob = Math.sin((this.beat * 2 * Math.PI) / SHIFTS + 0.6);
    shown[ASIDE]! += 0.035 * side * w;
    shown[AHEAD]! += 0.02 * bob * w;
    shown[DOWN]! += 0.012 * (1 + bob) * w;
    shown[HIPS]! += 4 * D * side * w;
    shown[CHEST]! -= 3.5 * D * side * w;
    shown[LEAN]! += 1.5 * D * bob * w;
    shown[ARM_UP]! += 3 * D * bob * w;
    shown[STICK]! += 5 * D * side * w;
    shown[STICK_UP]! -= 5 * D * bob * w;
    shown[LEFT_UP]! += 3 * D * side * w;
  }
  private readonly shown = new Float64Array(N);
  private alive = 0;
  private beat = 0;

  /** The skeleton from the numbers: hips, legs, spine, head, arms, stick. */
  private write(): void {
    const { bones, shown: x, rig, legs } = this;
    const spine = bones.spine;
    hipsTurn.setFromAxisAngle(UP, x[HIPS]!);
    hipsTurn.multiply(q.setFromAxisAngle(LEFTWARD, x[LEAN]! * 0.25));
    chestTurn.setFromAxisAngle(UP, x[CHEST]!);
    chestTurn.multiply(q.setFromAxisAngle(LEFTWARD, x[LEAN]!));
    chestTurn.multiply(q.setFromAxisAngle(AHEADWARD, x[TILT]!));
    // The hips, and the feet under them.
    if (legs > 1e-3) {
      rig.hips.updateWorldMatrix(true, true);
      for (let i = 0; i < 2; i++) rig.legs[i]![2].getWorldPosition(rig.goal(i));
      v.set(x[ASIDE]!, -x[DOWN]!, -x[AHEAD]!).add(this.hipsAt);
      v.applyQuaternion(rootTurn).add(here).sub(rig.hips.getWorldPosition(w));
      rig.moveHips(v.multiplyScalar(legs), 0);
      p.copy(rootTurn).multiply(hipsTurn).multiply(this.stands[0]!);
      setWorldRotation(bones.hips, p, legs);
      bones.hips.updateMatrixWorld(true);
      for (let i = 0; i < 2; i++) this.stand(i, legs);
    }
    // The spine turns by thirds from the hips to the chest, whoever has the hips.
    bones.hips.getWorldQuaternion(hipsTurn).multiply(q.copy(this.stands[0]!).invert());
    hipsTurn.premultiply(q.copy(rootTurn).invert());
    for (let i = 0; i < spine.length; i++) {
      turned.copy(hipsTurn).slerp(chestTurn, (i + 1) / spine.length);
      p.copy(rootTurn)
        .multiply(turned)
        .multiply(this.stands[i + 1]!);
      setWorldRotation(spine[i]!, p);
      spine[i]!.updateMatrixWorld(true);
    }
    // The eyes stay on whom it strikes.
    for (const [k, b] of [bones.neck, bones.head].entries()) {
      turned.setFromAxisAngle(UP, x[CHEST]! * (k === 0 ? 0.55 : 0.18));
      turned.multiply(q.setFromAxisAngle(LEFTWARD, x[LEAN]! * (k === 0 ? 0.6 : 0.35)));
      p.copy(rootTurn)
        .multiply(turned)
        .multiply(this.stands[spine.length + 1 + k]!);
      setWorldRotation(b, p);
      b.updateMatrixWorld(true);
    }
    // Both arms hang from the chest's own turn about the upright.
    chestTurn.setFromAxisAngle(UP, x[CHEST]!).premultiply(rootTurn);
    this.bend(bones.left, 3, x[LEFT]!, x[LEFT_UP]!, x[LEFT_OUT]!, -1);
    this.bend(bones.right, 0, x[ARM]!, x[ARM_UP]!, x[ARM_OUT]!, 1);
    const fist = bones.right[2];
    points(x[STICK]!, x[STICK_UP]!, chestTurn, way);
    v.copy(this.grip.axis).transformDirection(fist.matrixWorld);
    q.setFromUnitVectors(v, way);
    fist.getWorldQuaternion(p).premultiply(q);
    this.rolls(p);
    setWorldRotation(fist, p);
    fist.getWorldPosition(this.held).sub(here).applyQuaternion(q.copy(rootTurn).invert());
    fist.updateMatrixWorld(true);
  }

  /**
   * After a hit it took has bent the body: the blow goes on, hand and stick where they were on their
   * way. On guard they give with the rest.
   */
  steady(dt: number, bent: boolean): void {
    const strikes = this.row !== null && this.since < this.through;
    this.sure += Math.max(-dt / STEADIES, Math.min(dt / STEADIES, (strikes ? 1 : 0) - this.sure));
    if (!bent || !this.on || this.sure <= 0) return;
    const { right } = this.bones;
    const k = this.sure * this.sure * (3 - 2 * this.sure);
    right[0].updateMatrixWorld(true);
    this.root.getWorldPosition(here);
    this.root.getWorldQuaternion(rootTurn);
    right[2].getWorldPosition(palm);
    v.copy(this.held).applyQuaternion(rootTurn).add(here);
    for (let i = 0; i < 2; i++) bringWrist(right, right[2].getWorldPosition(palm).lerp(v, k));
    setWorldRotation(right[2], q.copy(rootTurn).multiply(this.fist), k);
    right[2].updateMatrixWorld(true);
  }
  private sure = 0;
  /** The wrist as this blow has it, in the root's frame. */
  private readonly held = new Vector3();

  /**
   * The hand's turn about the stick goes over to the arm's own from what it was, no faster than a
   * wrist: the shortest turn onto the stick may be the other way round from one picture to the next.
   */
  private rolls(want: Quaternion): void {
    const { fist } = this;
    // As it was, brought along with the stick; then the turn from that to what the arm wants.
    q.copy(rootTurn).multiply(fist);
    v.copy(this.grip.axis).applyQuaternion(q);
    q.premultiply(turned.setFromUnitVectors(v, way));
    turned.copy(q).invert().premultiply(want);
    let by = 2 * Math.atan2(turned.x * way.x + turned.y * way.y + turned.z * way.z, turned.w);
    by = Math.atan2(Math.sin(by), Math.cos(by));
    const most = ROLLS_AT * this.time;
    want.copy(q);
    if (by !== 0)
      want.premultiply(turned.setFromAxisAngle(way, Math.max(-most, Math.min(most, by))));
    fist.copy(rootTurn).invert().multiply(want);
  }
  /** The hand in the root's frame, as it was drawn; and this frame's time (s). */
  private readonly fist = new Quaternion();
  private time = 0;

  /** An arm to where its numbers have the hand; the elbow hangs down and out, and up with it. */
  private bend(arm: Arm, own: number, round: number, up: number, out: number, side: number): void {
    for (let i = 0; i < 3; i++) arm[i]!.quaternion.copy(this.arms[own + i]!);
    arm[0].updateMatrixWorld(true);
    arm[0].getWorldPosition(shoulder);
    arm[1].getWorldPosition(elbow);
    arm[2].getWorldPosition(wrist);
    const l1 = shoulder.distanceTo(elbow);
    const l2 = elbow.distanceTo(wrist);
    points(round, up, chestTurn, hand)
      .multiplyScalar(out * this.reach)
      .add(shoulder);
    const raised = Math.max(0, Math.sin(up));
    pole.set(side * (0.6 + 0.4 * raised), -0.8 + 0.9 * raised, 0.25 - 0.6 * raised);
    pole.applyQuaternion(chestTurn);
    solveTwoBone(shoulder, l1, l2, hand, pole, palm, end);
    aimBone(arm[0], shoulder, elbow, palm);
    arm[1].getWorldPosition(elbow);
    arm[2].getWorldPosition(wrist);
    aimBone(arm[1], elbow, wrist, end);
  }

  /** Leg `i` to where its foot stands; the heel comes up as the body leaves it behind. */
  private stand(i: number, share: number): void {
    const { rig } = this;
    const leg = rig.legs[i]!;
    const goal = rig.goal(i);
    v.copy(this.feet[i]!);
    v.y += this.ankle[i]!;
    // The sole's own turn, over the ground.
    const facing = this.yaw[i]!;
    q.setFromAxisAngle(UP, facing).multiply(this.flat(i));
    rig.hips.getWorldPosition(w);
    way.set(-Math.sin(facing), 0, -Math.cos(facing));
    const behind = w.sub(v).dot(way);
    const heel = Math.min(0.8, Math.max(0, behind - 0.16) * 2.2);
    if (heel > 0) {
      // Round the ball of the foot, which stays where it is.
      end
        .copy(way)
        .multiplyScalar(0.14)
        .setY(-this.ankle[i]! * 0.8);
      pole.crossVectors(way, UP);
      turned.setFromAxisAngle(pole, -heel);
      v.add(end).sub(end.applyQuaternion(turned));
      q.premultiply(turned);
    }
    goal.lerp(v, share);
    const over = rig.beyond(leg, goal);
    if (over > 0) {
      // Out of reach: it is dragged after the body rather than the leg pulled long.
      leg[0].getWorldPosition(w);
      const flat = Math.hypot(w.x - goal.x, w.z - goal.z);
      const down = w.y - goal.y;
      const long = Math.hypot(flat, down - over);
      const reach = Math.sqrt(Math.max(0, long * long - down * down));
      way.set(w.x - goal.x, 0, w.z - goal.z).multiplyScalar(1 - reach / Math.max(1e-6, flat));
      goal.add(way);
      if (share > 0.98) this.feet[i]!.add(way);
    }
    rig.reach(leg, goal);
    setWorldRotation(leg[2], q, share);
    leg[2].updateMatrixWorld(true);
  }

  /** The sole flat, pointing straight ahead: the idle's, without the way it was turned. */
  private flat(i: number): Quaternion {
    const s = this.soles[i]!;
    return turned.copy(s);
  }
}
