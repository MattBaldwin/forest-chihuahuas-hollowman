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
import {
  type BlowPlan,
  CHANNELS,
  type Channel,
  FISTS_UP,
  PLANS,
  type Pose,
  READY,
  TURNS,
} from './blow-plan';
import type { BodySkin } from './body-skin';
import { ClosedFist } from './closed-fist';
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
const TURNED = [HIPS, CHEST] as const;
const LEGS = [DOWN, AHEAD] as const;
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
const HIP_LEAN = at('hipLean');
const HIP_TILT = at('hipTilt');
const ELBOW = at('armElbow');
const LEFT_ELBOW = at('leftElbow');
const HEEL = at('heel');

const row = (p: Partial<Pose>): Float64Array =>
  Float64Array.from(CHANNELS, (c) => (p[c] ?? 0) * (TURNS.has(c) ? D : 1));
/** Held back, it sinks by up to so much, most of it in about so long (s); let go, it is up again in this. */
const SINKS_BY = row({ down: 0.045, hips: -7, chest: -11, lean: 5, armRound: -6, stickRound: -6 });
const SINKS_IN = 0.25;
const RISES_IN = 0.06;
/** A heavy one loads for so long before it is drawn right back (s). */
const LOADS_FOR = 0.2;
const READY_ROW = row(READY);
const FISTS_ROW = row(FISTS_UP);
/** A blow as curves: each channel's value and speed at each key. */
interface Row {
  readonly plan: BlowPlan;
  readonly times: readonly number[];
  readonly at: readonly Float64Array[];
  readonly speed: readonly Float64Array[];
  /** As it lands. */
  readonly lands: Float64Array;
  /** On guard after it. */
  readonly ready: Float64Array;
  /** What it goes on by while it loads. */
  readonly loads: Float64Array | null;
}
function curves(plan: BlowPlan): Row {
  const times = plan.keys.map((k) => k.t);
  const at = plan.keys.map(row);
  const n = at.length;
  const speed = at.map((_, i) => {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    // (Drawn back, it turns; gone through, it is still going.)
    const share = i === 0 ? 0 : i === n - 1 ? 0.5 : 1;
    return Float64Array.from(
      at[i]!,
      (_, c) => (share * (at[b]![c]! - at[a]![c]!)) / (times[b]! - times[a]!),
    );
  });
  const ready = plan.bare ? FISTS_ROW : READY_ROW;
  const loads = plan.loads ? row(plan.loads) : null;
  return { plan, times, at, speed, lands: at[times.indexOf(0)]!, ready, loads };
}
const ROWS = new Map<string, Row>(Object.entries(PLANS).map(([name, p]) => [name, curves(p)]));

/** From wherever the body is it has joined the recorded blow by its load, or in no less than this (s). */
const JOINS_IN = 0.06;
/** ... the stick's end going no faster than this for it (m/s), as long as there is this much of the time left. */
const GOES_AT = 24;
/** ... hips and chest turn into the load in that time; for a blow from above all the rest has to come up from below, and may take so much longer. */
const REST_TAKES = 1.3;
const LEAVES_IT = 0.92;
/** The aim comes in from so long before it lands (s), and has gone so long after. */
const AIMS = 0.12;
const LETS_GO = 0.14;
/** It comes off what it hit at this share of its speed, and is up to all of it so long after (s). */
const COMES_OFF = 0.35;
/** ... a fist at this one: it snaps back. */
const SNAPS_OFF = 1;
/** ... and the arm is in again in no more than this, whatever comes next (s). */
const PULLS_IN = 0.1;
const GETS_GOING = 0.06;
/** It is back on guard so long after it has gone through (s), and stays there so long. */
const COMES_BACK = 0.36;
const STAYS = 2.4;
const WALKS_ON = 0.3;
/** Standing ready, the weight goes over from one foot to the other in so long (s). */
const SHIFTS = 0.62;
/** Where along the stick it lands (m short of its end), and from a person's bones to their skin (m). */
const LOOKS = 3;
const LOOKS_GO = 0.3;
/** From so long before it lands (s) it is aimed under the head of one who is bent double. */
const DUCKS = 0.15;
/**
 * A hit stops the stick, not the body behind it: in the pause it presses on, so far (m, rad) and in so
 * long (s), elbow and wrist giving way; and lets go again as the blow goes on (s).
 */
const PRESS_AHEAD = 0.05;
const PRESS_DOWN = [0.025, 0.05] as const;
const PRESS_LEAN = [3 * D, 7 * D] as const;
const PRESS_ROUND = 8 * D;
/** Behind a straight arm there is less to give: any more, and the elbow folded in one picture. */
const PRESS_FIST = 2 * D;
const PRESSES_IN = 0.08;
const LETS_UP = 0.16;
/** Hips and chest stay behind a turn of the whole body by this share of it; less, late in the blow. */
const LAGS = [0.25, 0.4] as const;
const LAGS_LATE = 0.35;
/** This long before it lands (s) it finds out how wide they are, at so many places along the stick, up to so much (m). */
const FEELS = 0.09;
const FEELERS = 9;
const WIDEST = 0.18;
const NARROWEST = -0.08;
/** They go on moving in the same picture: this near is on it (m). */
const CLOSE = 0.01;
/** Across, it meets their side this much before the middle of it (m). */
const NEARER = 0.04;
/** An arm stretched right out gives this much more than one at ease (m). */
const EASES = 0.06;
const SHORT_OF_END = 0.05;
const FLESH = 0.175;
/** An open hand is a fist in (s). */
const CLENCHES_IN = 0.1;
/** The knuckles of a fist are so far ahead of its middle (m). */
const KNUCKLES = 0.03;
/** From the bone it is aimed at to the skin before it, if it is not felt; and at most (m). */
const FACE = 0.11;
const DEEPEST = 0.3;
const STRAIGHT_ON = [0, 0] as const;
/** An arm that strikes straight on is out this far (a share of its length). */
const STRAIGHT = 0.95;
/** A blow from above lands this much higher (m). */
const ABOVE = 0.1;
/** ... and this far to the right of the neck (m). */
const BESIDE = 0.135;
/** The wrist's angle between arm and stick as a blow lands (rad). */
const WRIST = 30 * D;
/** The arm reaches between these shares of its length as it lands. */
const NEAREST = 0.64;
/** The hips come after a target only once an arm this far out (a share of it) does not reach. */
const AT_EASE = 0.95;
/** ... and go in with a blow no nearer than for an arm bent to this. */
const BENT = 0.72;
/** The shoulder is so far ahead of the hips as it lands (m), if the blow does not say. */
const LEADS = 0.16;
/** The hips are at least this far ahead for it, as long as it has room (m). */
const CLOSE_BY = 0.08;
const FURTHEST = 0.975;
/** The hips go this far ahead of the place the sim has the body at, for a far target (m). */
const HIPS_MOST = 0.42;
/** A fist on the walk plants the feet, and lunges, for whoever is further off than this (m). */
const LUNGES_FROM = 0.8;
/** Stood still for so long it no longer makes off (s). */
const MAKES_OFF = 0.25;
/** Walking backwards the hips come along again no faster than this after it (m/s). */
const COMES_ALONG = 2;
/** Out of a lunge for one close by, the hips come back no faster than this (m/s), until so long before it lands (s). */
const DRAWS_BACK = 4.5;
const DRAWS_BACK_UNTIL = 0.06;
/** ... the back bends so far further to reach one the hips may not go back to (rad) ... */
const BENDS_AFTER = 0.5;
/** ... and a walk has the legs again at this rate (1/s). */
const LETS_WALK = 5;
/** A fist has no stick to make up for it. */
const HIPS_AFTER_A_FIST = 0.6;
/** ... and to the side of one they pass, who is out of its reach by then. */
const SIDEWAYS = 0.2;
const HIPS_LEAST = -0.24;
/** From the hips to the front foot and the back one, and to their sides (m). */
const FRONT = 0.27;
const BACK = -0.27;
const WIDE = 0.13;
/**
 * ... on guard with bare fists. The camera of a fight stands 34 to 39 degrees off to the right
 * behind the player: one foot well behind the other they were in one line there, one leg to the eye.
 */
const GUARD_FRONT = 0.14;
const GUARD_BACK = -0.12;
const GUARD_WIDE = 0.205;
/** ... and with a stick: further out than its legs are long, they went on stepping on the spot. */
const STICK_FRONT = 0.12;
const STICK_BACK = -0.2;
/**
 * ... unless one looks at the body from so far round its left (rad): turned to somebody on the right
 * of the picture. These two would be in line there, and the feet well behind each other are not.
 */
const SEEN_ASIDE = 52 * D;
const SEEN_BACK = 44 * D;
/** ... and into a blow: the legs reach no further out. */
const FIST_WIDE = 0.18;
const STRIDES = 0.08;
/** The ball of a foot lies this far ahead of its ankle (m). */
const BALL = 0.14;
/** For so long after it is through a blow taken does not stop it (s). */
const FOLLOWS = 0.15;
/** The feet are no further apart than this (m), or the one behind comes after so fast (m/s). */
const SPLITS = 0.86;
const DRAGS_AT = 6;
/** Under a fist's lunge the one behind reaches so far back from the hips, up on its ball (m). */
const TRAILS_BY = 0.44;
/** ... and the one in front lands so much less far out, for whom it strikes right on its side (m). */
const TURNS_BACK = 0.16;
/** A foot in the air as a blow begins that needs it on the ground is there in (s). */
const COMES_DOWN_IN = 0.05;
/** A foot that comes through lands up to this much shorter in a long lunge (m). */
const CARRIED = 0.24;
/** The heel of the one behind comes round at (rad/s). */
const COMES_ROUND_AT = 7;
/** Slower than this (m/s) one foot is always on the ground. */
const STANDS_AT = 0.5;
/** Taken over from a walk, its knees take so long to bend for where the feet stand (s). */
const KNEES_BEND_IN = 0.12;
/** Through several it goes round this fast (rad/s), so far past the last of them (rad), and keeps this much of its speed. */
const ROUND = 11;
const PAST = 0.3;
const SWEEPS = 0.45;
/** The arm is out this far then (a share of its length). */
const STRETCHED = 0.95;
/** ... and that far so long after it has touched the first (s). */
const STRETCHES_IN = 0.07;
const DRIVES = 0.24;
/** ... by no more than this: held back for one close by, they threw the head 34 cm ahead in one picture. */
const DRIVES_MOST = 0.3;
/** The arm goes round no further than this from the chest: to its own side, and across it (rad). */
const ARM_BACK = -100 * D;
const ARM_ACROSS = 68 * D;

/** How the soles stand (rad outward): the front one, the back one. */
/**
 * The heel comes up no further than this under a fist: the boot has no toes to bend, and tipped up whole
 * (50 degrees) it showed its sole and looked like the foot in the air.
 */
const HEEL_UP = 27 * D;
const FRONT_TOE = 6 * D;
const BACK_TOE = 38 * D;
/** The chest turns this far against them (rad). */
const TWIST = 47 * D;
/** ... turned this share of the way to whom it strikes. */
const STEPS_ROUND = 0.6;
/** ... of no more than this, on top of what the body turns itself (rad). */
const LEANS_ROUND = 0.9;
/** On the walk it lands at least so far over the hips (m), the stick up by this (degrees). */
const WALKS_HIGH = 0.45;
const WALKS_RISES = 14;
/** One bent double is struck this far below the head's joint (m). */
const UNDER_HEAD = 0.05;
/** Whose head is lower than this is on the ground (m). */
const LIES_BELOW = 0.7;
/** A blow at somebody this far round from the way it goes plants the feet for it (rad). */
const PLANTS_FROM = 0.8;
/** ... and takes them from the walk this fast (1/s). */
const PLANTS_AT = 25;
/** That step comes down so long before the blow (s): there is no time for more. */
const STAMPS_BY = 0.02;
/** The stick carried up at the shoulder beside somebody: where arm and stick are, and when. */
const TUCKS = {
  arm: -30 * D,
  armUp: -30 * D,
  armOut: 0.5,
  stick: -20 * D,
  stickUp: 128 * D,
  /** From so far round to the side of the stick, and all of it from there (rad). */
  from: 0.25,
  full: 0.8,
  /** Whoever is nearer than this (m). */
  within: 1.9,
  /** It is let go so long before it lands, and wholly by then (s). */
  lets: 0.085,
  lands: 0.02,
  /** How fast it goes up there and comes down (a share per second). */
  at: 60,
  up: 10,
  down: 10,
};
/** In the hit pause the stick stays on them as the legs walk on, so far round, this fast (rad, rad/s) ... */
const HANGS_ON = 0.9;
const HANGS_ON_AT = 9;
/** ... and comes after the body in about this long (s). */
const COMES_AFTER = 0.09;
/**
 * How far each knee points out to its side (rad), the front one and the other. Seen from behind and above,
 * a thigh that points away from the camera is drawn as nothing: they stood there on one leg, the other
 * foot on a stair. Turned out, both knees are seen below the shirt.
 */
const KNEES_OUT = { fists: [-35 * D, 50 * D], stick: [50 * D, -25 * D] } as const;
/**
 * On guard, so long after the blow landed (s), the hips sink so far
 * for a foot that is out of reach (m), and no faster than this (m/s).
 */
const GIVES_AFTER = { fists: 0.15, stick: 0.04 } as const;
const GIVES_WAY = 0.08;
const GIVES_AT = 0.4;
/** Drawn back for the next blow with a stick a foot is up on its ball for so much (m), then they go down by up to this, and up at (m/s). */
const UP_ON_IT = 0.055;
const SINKS_FOR = 0.1;
const UP_AGAIN = 1.2;
/** ... with this long to go (s): from there on the blow has the hips. */
const DRAWN_BACK_TO = 0.1;
/** A step takes so long (s), and lifts the foot so high (m). */
const STEP = 0.17;
const LIFT = 0.085;
/**
 * With bare fists one stands over both feet: the front one stays where it is unless it is this far
 * off (m), and else takes one short step, low over the ground, that is down before the fist lands.
 * From a camera that looks down on it a foot in the air is what one sees of a blow.
 */
const FIST_STAYS = 0.25;
const FIST_STRIDE = 0.14;
const FIST_LIFT = 0.02;
/** ... and on its way home so high, with the stick too: the knee came up level on the screen. */
const HOME_LIFT = 0.031;
/**
 * ... but the one behind this high: it stands on its ball, and lifted no higher than its heel already is
 * it slid home over the ground.
 */
const REAR_LIFT = 0.05;
/** ... all of it while it is this far from where it goes (m). */
const STILL_FAR = 0.12;
/**
 * Between two blows of a fist the feet stay where they stand, and the hips over them: no further behind
 * the front one than its leg, so much of its whole length from the hips to the ankle, lets them. Drawn back to where the
 * first began, they dragged the boot home over the ground after every blow. How softly it holds them (m).
 */
const FRONT_LEG = 0.938;
/** ... or by so much longer than the knees then leave it: as he straightens up, it does too. */
const LONGER = 0.01;
/** ... with the knees giving so far for it, that they are this much of it over the ankle. */
const KNEES_GIVE = 0.872;
/** ... and up again to this much, on guard, so long after it landed (s): knees soft, not sat in. */
const KNEES_SOFT = 0.945;
/** ... and so much while a foot steps home: its leg has to get there. */
const KNEES_STEP = 0.91;
const RISES_AFTER = 0.05;
/** How fast they do (1/s). */
const RISES_AT = 14;
const HOLDS_SOFTLY = 0.01;
/** ... and lets them go after a foot that steps home this fast (m/s). */
const LETS_HOME = 1.4;
/** Under a fist the front foot lands so far ahead of where the hips will be (m): they come over it. */
const UNDER_THEM = 0.14;
/** ... and the back one has come up by the blow, if the hips would leave it further behind (m). */
const COMES_UP = 0.32;
/** ... to so far behind them (m), where its leg reaches the ground through all of it. */
const STAYS_NEAR = 0.195;
/** Up on its ball the ankle of that one is so much higher, and so much further on (m). */
const ON_ITS_BALL = 0.05;
/** From the middle of the hips out to where a leg begins (m). */
const HIP_WIDE = 0.09;
/** Once a blow is through and no other comes, so long after it (s), the front one steps home, first of the two. */
const GOES_HOME = 0.12;
/** ... and until then both stand, however wide (m). */
const STAYS_WIDE = 0.75;
/** A foot goes no further up or down after the ground than this (m). */
const STEEPEST = 0.2;
/** ... and the hips by this share of it, with the lower foot. */
const SETTLES = 0.5;
/** Past this far against the feet the chest turns them with it (rad), no faster than this (rad/s). */
const PIVOTS_PAST = 36 * D;
const PIVOTS_AT = 7.4;
/** The foot that steps into a blow stands so long before it lands (s): the body strikes over it. */
const DOWN_BY = 0.045;
/** So long after a blow is through (s) the feet go back to guard. */
const GATHERED = 0.25;
/** Until so long after a blow is through (s) no foot moves for less than this (m). */
const STANDS = 0.14;
/**
 * ... and with the stick, where the front leg is in the camera's way for as long as it stands out there;
 * the last of the three is through later, and its feet stay where they are until then.
 */
const STICK_STANDS = { across: 0.02, overhead: -0.03 } as const;
/** The legs are up again so long after the stick lands (s): from then on they are both to be seen. */
const RISE_LASTS = { across: 0.23, overhead: 0.4 } as const;
/** ... for the last of them, back by this share. */
const OVER_BOTH = 0.3;
/** ... and once it is through, in no more than this, whatever arm and stick still have to do (s). */
const LEGS_HOME = 0.22;
const STAYS_IN = 0.5;
/** With this long to go (s) the foot in front goes back under the body, for the other to come through. */
const GATHERS = 0.12;
/** The foot that carries the weight stays where it is, unless it would stand this far ahead of its place (m). */
const IN_THE_WAY = 0.42;
/** The back one is in front of where the hips will be by this much: it has to go (m). */
const IN_FRONT = 0.15;
/** The step into a blow takes so long at most (s), and no less than so long. */
const STRIDE = 0.24;
const QUICK = 0.08;
/** ... and one about to land on its way home goes out again in this. */
const OUT_AGAIN = 0.12;
/** A foot further than this from where it should stand steps there (m). */
const OFF = 0.13;
/** ... and with a stick this far: a foot left out in front is a foot on a stair, seen from behind. */
const STICK_OFF = 0.09;
/** Past this far behind the hips a foot cannot wait for the other one (m). */
const TRAILS = 0.72;

/** With a stick the front foot may come in by this on its step into a blow (m). */
const COMES_IN = 0.06;
/** Sent elsewhere in mid-step, it takes the time this speed needs; and comes up and down at this (m/s). */
const STEPS_AT = 4;
const STRIDES_AT = 7;
const LIFTS_AT = 2.8;
/** A foot whose leg is too short comes up on its ball, so much for each metre it lacks (rad/m). */
const ON_TOES = 6;
/** The hips are thrown into a blow no faster than this from where they are (m/s, on the whole). */
const THROWN_AT = 2.46;

const UP = new Vector3(0, 1, 0);
const here = new Vector3();
const outward = new Vector3();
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
const from = new Vector3();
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
/** ... and the stick of a rising blow is so much flatter than the way down to them (rad). */
const FLATTER = 6 * D;

/** With so long to go (s) nothing takes a blow away any more: the picture it lands in is shown. */
const LANDS_NEXT = 0.055;

/** This near to landing it has landed (s), at nobody. */
const AS_GOOD_AS = 0.004;
/** Waiting for the word that it hits, a blow goes on at no less than this share of its speed. */
const SLOWEST = 0.5;
/** ... and when it is behind, this share of it is made good in a second. */
const CATCHES_UP = 16;
/** ... and at one who runs in, while it is still drawn back, where hardly anybody sees it (1/s). */
const LOADS_UP = 32;
/** From this fast on somebody runs in on it (m/s); it reaches out for them this long before it lands (s). */
const RUNS = 3;
const REACHES_IN = 0.05;
const REACHES = [ARM_OUT, LEAN];
/** Struck in a blow of its own, the body gives under it, and hand and stick are back on their way in so long (s). */
const STEADIES = 0.12;
/** ... and give with the bent body again over so long: at once, they hopped 0.7 m to where it had them (s). */
const LETS_GIVE = 0.2;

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
  /** Drawn from the press alone: the sim has yet to begin it, and may not (the press may be held). */
  readonly early?: boolean;
  /** Whom it is at, and how far off that is drawn (m); null: nothing. */
  readonly at: {
    distance: number;
    bearing: number;
    height?: number;
    onward?: number;
    /** How fast they come nearer by themselves (m/s). */
    runs?: number;
    /** They are drawn after the body: as it is posed they still stand where the last picture had them. */
    behind?: boolean;
  } | null;
  /** Somebody else it hits stands this far round to the left (rad), and has yet to be touched. */
  readonly due?: number | undefined;
  /** The body has yet to turn by so much to face it (rad). */
  readonly turns: number;
  readonly trunk: Trunk | null;
  /** At nobody: who stands before it, just out of its reach; none if left out. */
  readonly passes?: Trunk | null | undefined;
  /** At nobody as yet, and nobody before it: who stands nearest beside it; none if left out. */
  readonly nearest?: Trunk | null | undefined;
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

/** A fist from further below than this goes up under the chin (degrees). */
const LIFTS = -35;

export class BlowBody {
  private readonly root: Object3D;
  private readonly rig: LegRig;
  private readonly bones: BlowBones;
  private readonly grip: GripFrame;
  /** Hand-local: the way what it strikes with points, the stick or the knuckles. */
  private axis: Vector3;
  private readonly fingers: ClosedFist;
  /** Each channel, its speed, and where it is going. */
  private readonly x = new Float64Array(N);
  private readonly dx = new Float64Array(N);
  private readonly to = new Float64Array(N);
  private readonly speed = new Float64Array(N);
  private readonly lands = new Float64Array(N);
  /** Standing in the idle, in the root's frame: hips, spine, neck and head; the soles. */
  private readonly stands: Quaternion[] = [];
  private readonly soles: Quaternion[] = [];
  private readonly links: Vector3[] = [];
  private readonly hipsAt = new Vector3();
  private readonly ankle = [0, 0];
  /** From each ankle to the ends of its sole, as the foot is turned (m). */
  private readonly under: Vector3[][] = [];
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
  /** The foot that comes through has made its step for this blow. */
  private strode = false;
  /** How fast the sim carries the body (m/s). */
  private carried = 0;
  private readonly stepping = new Float64Array([-1, -1]);
  private readonly takes = new Float64Array(2);
  private front: 0 | 1 = 0;
  private stood = false;

  /** `soles`: per foot, the ends of the sole as drawn, in its own space (`findSoles`). */
  constructor(
    root: Object3D,
    rig: LegRig,
    bones: BlowBones,
    grip: GripFrame,
    soles: readonly (readonly Vector3[])[] | null = null,
  ) {
    this.root = root;
    this.rig = rig;
    this.bones = bones;
    this.grip = grip;
    this.axis = grip.axis;
    this.fingers = new ClosedFist(root, bones.right[2], grip);
    root.updateWorldMatrix(true, true);
    root.getWorldQuaternion(rootTurn).invert();
    const own = (o: Object3D) => o.getWorldQuaternion(new Quaternion()).premultiply(rootTurn);
    this.stands = [bones.hips, ...bones.spine, bones.neck, bones.head].map(own);
    this.soles = rig.legs.map((l) => own(l[2]));
    // (The boots are made with their toes a little out.)
    this.soles.forEach((s, i) => {
      v.set(0, 1, 0).applyQuaternion(s);
      this.splay[i] = Math.atan2(-v.x, -v.z);
    });
    root.getWorldPosition(here);
    bones.hips.getWorldPosition(this.hipsAt).sub(here).applyQuaternion(rootTurn);
    // From each bone to the next, up to the shoulder of the arm that strikes.
    const chain = [bones.hips, ...bones.spine, bones.right[0]];
    const spots = chain.map((b) => b.getWorldPosition(new Vector3()).applyQuaternion(rootTurn));
    this.links = spots.slice(1).map((s, i) => s.clone().sub(spots[i]!));
    // (Over its own sole: over the root, a boot whose sole is higher than the old one's hung there.)
    rig.legs.forEach((l, i) => {
      l[2].getWorldPosition(w);
      l[2].getWorldQuaternion(q).invert();
      const under = soles?.[i]?.map((p) => l[2].localToWorld(p.clone()).sub(w)) ?? [];
      this.ankle[i] = under.length ? -Math.min(...under.map((p) => p.y)) : w.y - here.y;
      this.under.push(under.map((p) => p.applyQuaternion(q)));
    });
    this.stoodUp = this.hipsAt.y - this.ankle[this.front]!;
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

  /** A blow of the empty hand. */
  static isBare(motion: string | undefined): boolean {
    return motion !== undefined && ROWS.get(motion)?.plan.bare === true;
  }

  /** A blow it can draw, and has not begun. */
  isNew(clock: { readonly id: number; readonly motion: string }): boolean {
    return clock.id !== this.id && ROWS.has(clock.motion);
  }

  /** The ground it stands on (`CharacterView.groundAt`). */
  groundAt: ((x: number, z: number) => number) | null = null;

  /** Where one looks at it from (`CharacterView.seenFrom`). */
  seenFrom: Vector3 | null = null;
  /** ... which is from so far round that it stands on guard with one foot well behind the other. */
  private aside = false;

  /** How much the hips are up or down with the ground, and with the lower foot (m). */
  private settles = 0;

  /** The foot a bare-fisted blow has in the air, on its way to where it is needed (-1: both stand). */
  get stepsWith(): number {
    if (!this.isBare) return -1;
    return this.stepping[0]! >= 0 ? 0 : this.stepping[1]! >= 0 ? 1 : -1;
  }

  /** ... for so long yet (s). */
  stepsFor(foot: number): number {
    return this.stepping[foot]!;
  }

  /** The last blow was a straight to the face. */
  private straight = false;

  /** A fist comes from so far round to the right of whom it is at (rad); null: it has no side of its own. */
  get comesFrom(): number | null {
    const plan = this.on ? this.row?.plan : undefined;
    return plan?.bare ? (plan.from?.[0] ?? 0) * D : null;
  }

  /** ... and up at them from below, steeply enough to lift a chin. */
  get comesUp(): boolean {
    const plan = this.on ? this.row?.plan : undefined;
    return plan?.bare === true && (plan.from?.[1] ?? 0) < LIFTS;
  }

  /** It poses the body. */
  get active(): boolean {
    return this.on;
  }

  /** The next picture is the one it lands in, or it lies on them and waits for the word that it has. */
  get landsNext(): boolean {
    return this.on && (this.waits || (this.since < 0 && this.left < LANDS_NEXT));
  }

  /** It is on its way round from the first it hit to others in its way. */
  get goesOnRound(): boolean {
    return this.on && this.round !== 0 && this.since >= 0 && this.since < this.through;
  }

  /** It stands still on the first it hit, and has others to go on to. */
  get staysOnHit(): boolean {
    return this.on && this.round !== 0 && this.since === 0;
  }

  /** It has landed, and is on its way through whom it hit or on from there. */
  get comesThrough(): boolean {
    return this.on && this.since > 0 && this.since < this.through + FOLLOWS;
  }

  /** It stood over its feet as this blow took it over, not thrown back or bent by one it took. */
  wasUpright = true;

  /** While something else has the body: where it is. */
  follows(): void {
    this.root.getWorldPosition(this.wasAt);
  }

  /** It moves away from whom it strikes at, whichever way it still faces; a pause does not count. */
  private walksOff(clock: BlowClock, real: number): boolean {
    const them = clock.trunk ?? clock.passes ?? clock.nearest;
    const far = this.went.length();
    this.paused = far < STANDS_AT * real ? this.paused + real : 0;
    if (!them || this.paused > MAKES_OFF) return (this.leaves = false);
    if (this.paused > 0 || real <= 0) return this.leaves;
    v.setFromMatrixPosition(them.hips.matrixWorld).sub(here).setY(0).normalize();
    return (this.leaves = this.went.dot(v) < 0);
  }

  /** The share of the legs it has. */
  get legWeight(): number {
    return this.on ? this.legs : 0;
  }

  /** Something else has the body: the next blow begins from wherever it is then. */
  drop(): void {
    this.waits = false;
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
    this.root.getWorldQuaternion(rootTurn);
    way.copy(AHEADWARD).applyQuaternion(rootTurn);
    const faced = Math.atan2(-way.x, -way.z);
    const turns = Math.atan2(Math.sin(faced - this.faced), Math.cos(faced - this.faced));
    this.faced = faced;
    this.root.getWorldPosition(here);
    if (this.seenFrom) {
      const looks = Math.atan2(this.seenFrom.x - here.x, this.seenFrom.z - here.z) - faced;
      const round = Math.atan2(Math.sin(looks), Math.cos(looks));
      this.aside = round > (this.aside ? SEEN_BACK : SEEN_ASIDE);
    }
    const on = this.went.subVectors(here, this.wasAt).dot(way);
    if (real > 0) this.backs = on < -STANDS_AT * real;
    this.gone = this.backs ? this.gone - on : 0;
    this.wasAt.copy(here);
    const leaves = clock ? this.walksOff(clock, real) : false;
    if (clock && clock.left > 0) this.heads = clock.turns;
    if (clock && clock.id !== this.id) {
      this.id = clock.id;
      this.row = ROWS.get(clock.motion) ?? null;
      // (Whoever makes off from them has a jab for them, whatever it would be.)
      if (this.row?.plan.bare && leaves) this.row = ROWS.get('jab')!;
      // (One straight after another: the second goes for the belly. Three to the face in a row were one
      // picture three times, and so was what they did.)
      else if (clock.motion === 'straight' && this.straight && clock.at?.height === undefined)
        this.row = ROWS.get('low')!;
      this.straight = this.row === ROWS.get('straight');
      if (this.row) this.holds(this.row.plan.bare === true);
      // (Straight out of the hit pause: it has stood still, and sets off again as out of any.)
      if (this.on && this.since === 0)
        for (let i = 0; i < N; i++) this.dx[i]! *= this.isBare ? SNAPS_OFF : COMES_OFF;
      this.since = -1;
      this.sinks = 0;
      this.wide = 0;
      this.beside = 0;
      this.farRound = 0;
      this.farOff = 0;
      this.gone = 0;
      // (On a walk's legs they were where those had them.)
      this.stayed = this.x[AHEAD]! * this.legs;
      this.left = Infinity;
      this.round = 0;
      this.hipsFrom = this.x[AHEAD]!;
      this.hipsGo = THROWN_AT * Math.max(0.02, clock.left + dt);
      // On the way somewhere, a foot in the air as it begins is the one that comes through with it:
      // there is no time to put it down and take the other. Else it comes down at once and stands.
      const plans = this.row?.plan.foot ?? 0;
      const stands = plans === 0 ? 1 : 0;
      const flies = pace > STANDS_AT && this.stepping[stands]! > COMES_DOWN_IN;
      this.steps = flies ? stands : plans;
      if (flies) {
        this.strode = true;
        const lands = Math.max(COMES_DOWN_IN, clock.left - DOWN_BY);
        this.stepping[stands] = Math.min(this.stepping[stands]!, lands);
      } else {
        this.stepping[stands] = Math.min(this.stepping[stands]!, COMES_DOWN_IN);
        // (Caught about to land on its way home it has a step's time to go out again, and one
        // that stamps whenever it is: in what was left of that one it was flung out, 0.4 m in a picture.)
        const late = this.stepping[plans]! >= 0 && this.stepping[plans]! < QUICK;
        if (late || (this.row?.plan.gathers !== undefined && this.stepping[plans]! >= 0)) {
          const has = Math.min(late ? OUT_AGAIN : STRIDE, clock.left - DOWN_BY);
          if (has > this.stepping[plans]!) this.stepping[plans] = this.takes[plans] = has;
        }
      }
      if (this.row) this.through = this.row.times.at(-1)!;
      if (!this.on) {
        began = true;
        this.off.set(0, 0, 0);
        this.offRoot.set(0, 0, 0);
      }
      this.on = this.row !== null;
      this.fresh = true;
    }
    if (!this.on) return false;
    // (Struck beside the way it walks, the blow has its own step: a walk's legs go on past them.)
    if (this.fresh && clock?.at && this.row && pace > STANDS_AT) {
      this.farRound = Math.abs(this.wayTo(clock.at, clock.trunk));
      this.steps = this.row.plan.foot;
    }
    // (Nor does an arm alone reach as far as a stick.)
    const beside =
      (this.farRound > PLANTS_FROM || this.farOff > LUNGES_FROM) && this.since < this.through;
    const plants = beside ? 1 : 1 - walks;
    const rate = beside ? PLANTS_AT : this.backs && this.isBare ? LETS_WALK : 12;
    this.legs = began ? plants : this.legs + (plants - this.legs) * Math.min(1, rate * dt);
    if (beside && !this.planted) this.goesOut = true;
    this.planted = beside;
    this.root.getWorldQuaternion(rootTurn);
    this.root.getWorldPosition(here);
    const coming = this.since < 0;
    if (this.fresh) for (let i = 0; i < 2; i++) this.x[TURNED[i]!]! -= turns * LAGS[i]!;
    else if (coming) this.staysBehind(turns);
    this.picture = real;
    if (clock && this.row) this.goTo(clock, dt, pace);
    else if (this.since < 0) this.since = this.through;
    const landsNow = coming && this.since >= 0;
    this.waits = clock?.holds === true && this.since === 0;
    this.lain = this.waits ? this.lain + real : 0;
    // (On the frame it lands it stays there: that is the one that shows it.)
    if (this.since >= 0 && !landsNow && !clock?.holds) {
      if (clock) this.goesRound(clock.due);
      this.comeBack(dt);
    }
    // (Fists come down again as soon as the legs walk on.)
    if (this.since > COMES_BACK + (this.isBare && this.legs < 0.5 ? WALKS_ON : STAYS)) {
      this.drop();
      return false;
    }
    this.walkFeet(dt, clock?.left ?? 0, pace);
    this.standsSince = this.stepping[this.front]! < 0 ? this.standsSince + dt : 0;
    this.gives(landsNow ? 0 : dt, landsNow ? 0 : real);
    if (clock) this.staysOn(clock, dt, real);
    else this.stays *= Math.exp(-dt / COMES_AFTER);
    this.tucks(clock, dt, pace);
    this.live(dt);
    this.time = dt;
    this.clenched = Math.min(1, this.clenched + real / CLENCHES_IN);
    this.write();
    if (this.since < 0) this.reckon();
    else if (landsNow && clock?.at) {
      // The picture that shows it is exact: what is left between reckoned and drawn goes in here.
      for (let i = 0; i < LOOKS; i++) {
        this.reckon();
        this.looking = i > 0;
        this.meets(clock, pace);
        // (Each look goes only part of the way: one that finds an arm in its way threw the arm up by 10 degrees.)
        if (i > 0 && !this.isBare)
          for (let c = 0; c < N; c++)
            this.lands[c] = this.shown[c]! + (this.lands[c]! - this.shown[c]!) * LOOKS_GO;
        for (let c = 0; c < N; c++) this.led[c] = this.lands[c]! - this.row!.lands[c]!;
        this.x.set(this.lands);
        this.shown.set(this.x);
        this.time = 0;
        this.write(i === LOOKS - 1);
      }
      this.looking = false;
      this.press(clock, pace);
      this.goesRound(clock.at.onward);
    }
    return began;
  }

  /** The front foot has stood where it stands for so long (s). */
  private standsSince = 0;
  /** Which way the body as a whole faced on the last frame (rad). */
  private faced = 0;

  /**
   * Turned to somebody else as it winds up, it does not go round like a figure on a plate: the feet
   * step, the hips follow, and the chest, with arm and stick, comes after.
   */
  private staysBehind(turns: number): void {
    if (turns === 0) return;
    const u = Math.min(1, this.gapAge / this.gapLasts);
    const left = 1 - u * u * (3 - 2 * u);
    for (let i = 0; i < 2; i++) {
      const by = turns * LAGS[i]! * Math.min(1, left / LAGS_LATE);
      this.x[TURNED[i]!]! -= by;
      if (left > 0) this.gap[TURNED[i]!]! -= by / Math.max(LAGS_LATE, left);
    }
  }

  /** What the pause adds to each channel in the end, and how much of it there is (0..1). */
  private readonly given = new Float64Array(N);
  private pressed = 0;
  /** So much nearer than they are drawn they will be as it lands (m). */
  private runs = 0;
  /** How long this picture is (s). */
  private picture = 0;
  /** Once more in the same picture. */
  private looking = false;
  /** While the blow is reckoned for a body that has pressed on. */
  private pressing = false;

  /** Round so much further the stick stays on whom it struck as the legs walk on past them (rad). */
  private stays = 0;
  private struckAt = 0;

  /** The legs walk on in the hit pause: chest and arm turn back to whom it struck, and come after. */
  private staysOn(clock: BlowClock, dt: number, real: number): void {
    if (dt > 0 || this.legs > 0.5 || !clock.at || this.since < 0) {
      this.stays *= Math.exp(-dt / COMES_AFTER);
      if (Math.abs(this.stays) < 1e-3) this.stays = 0;
      if (this.since <= 0 && clock.at) this.struckAt = this.wayTo(clock.at, clock.trunk);
      return;
    }
    const by = this.wayTo(clock.at, clock.trunk) - this.struckAt;
    const to = Math.max(-HANGS_ON, Math.min(HANGS_ON, Math.atan2(Math.sin(by), Math.cos(by))));
    this.stays += Math.max(-HANGS_ON_AT * real, Math.min(HANGS_ON_AT * real, to - this.stays));
  }

  /** How far the stick is carried up at the shoulder, clear of somebody beside the player (0..1). */
  private tucked = 0;
  /** How far round they were as the blow began: on the side it is drawn back to, and on either (rad). */
  private beside = 0;
  private farRound = 0;
  /** It has taken the feet from the walk for its own step. */
  private planted = false;
  private goesOut = false;

  /**
   * One who stands on the side the stick is drawn back to would have it go through them: until the
   * body has turned to them it is carried upright at the shoulder, and comes down on them from there.
   */
  private tucks(clock: BlowClock | null, dt: number, pace: number): void {
    const comes = this.row?.plan.comes ?? 0;
    let to = 0;
    if (clock && comes !== 0 && this.since < 0 && pace > STANDS_AT) {
      let distance = Infinity;
      this.root.getWorldPosition(here);
      if (clock.at) {
        this.farRound = Math.max(this.farRound, Math.abs(this.wayTo(clock.at, clock.trunk)));
        if (clock.at.height === undefined) distance = clock.at.distance;
      } else if (clock.nearest) {
        // (Until the word comes whom it is at, whoever stands there has to be kept clear of.)
        v.setFromMatrixPosition(clock.nearest.hips.matrixWorld);
        distance = Math.hypot(v.x - here.x, v.z - here.z);
        v.setFromMatrixPosition(clock.nearest.head.matrixWorld);
        if (v.y - here.y < LIES_BELOW) distance = Infinity;
      }
      const near = Math.min(1, Math.max(0, (TUCKS.within - distance) / 0.4));
      if (near > 0) {
        // (How far round they were as it began: as the body turns to them the stick goes past them.)
        const way = this.wayTo(clock.at, clock.at ? clock.trunk : clock.nearest!);
        this.beside = Math.max(this.beside, -comes * way);
        const late = (clock.left - TUCKS.lands) / (TUCKS.lets - TUCKS.lands);
        const beside = (this.beside - TUCKS.from) / (TUCKS.full - TUCKS.from);
        to = Math.min(1, Math.max(0, beside)) * near * Math.min(1, Math.max(0, late));
      }
    }
    const by = (to - this.tucked) * (1 - Math.exp(-TUCKS.at * dt));
    this.tucked += Math.max(-TUCKS.down * dt, Math.min(TUCKS.up * dt, by));
    if (this.tucked < 1e-3) this.tucked = 0;
  }

  /** Reckon where the body presses on to from here, the stick staying where it is. */
  private press(clock: BlowClock, pace: number): void {
    this.pressing = true;
    this.meets(clock, pace);
    this.pressing = false;
    for (let i = 0; i < N; i++) this.given[i] = this.lands[i]! - this.x[i]!;
    this.pressed = 1e-6;
  }

  /** On into the hit while the picture stands (`dt` 0), quick at first; then out of it. */
  private gives(dt: number, real: number): void {
    if (this.pressed <= 0) return;
    if (dt > 0) this.pressed = Math.max(0, this.pressed - dt / LETS_UP);
    else this.pressed += (1 - this.pressed) * (1 - Math.exp((-3 * real) / PRESSES_IN));
  }

  /** On the way to the blow: `clock.left` s from now it lands. */
  private goTo(clock: BlowClock, dt: number, pace: number): void {
    const { row, led, lands } = this;
    if (this.since >= 0) return;
    this.meets(clock, pace);
    // At nobody there is nothing to wait for: a late word from the authority does not hold it up.
    const soon = Math.min(clock.left, this.left - dt);
    // At somebody the clock waits now and then for the authority: the body slows, and does not stop.
    const waits = Math.max(AS_GOOD_AS, Math.min(clock.left, this.left - SLOWEST * dt));
    const free = soon < AS_GOOD_AS ? 0 : soon;
    let left = !clock.at ? free : clock.left > 0 ? waits : 0;
    // (Nor does it leap when the word comes early: it catches up over the next pictures, most of it
    // while it is still loading, and all of it by the time it lands.)
    if (left > AS_GOOD_AS && this.left < Infinity) {
      const behind = Math.max(0, this.left - dt - clock.left);
      const evenly = (behind * dt) / (clock.left + dt);
      const loads = this.left > -row!.times[0]! && (clock.at?.runs ?? 0) >= RUNS;
      left = Math.max(
        left,
        this.left -
          dt -
          Math.max(evenly, behind * (1 - Math.exp(-(loads ? LOADS_UP : CATCHES_UP) * dt))),
      );
    }
    // (A press that is held on may be another blow yet: it stays drawn back until this one begins.)
    this.early = clock.early === true;
    this.drawn = this.early && left < Math.min(this.left, -row!.times[0]!);
    this.sinks = this.drawn ? this.sinks + dt : this.sinks * Math.exp(-dt / RISES_IN);
    if (this.drawn) left = Math.min(this.left, -row!.times[0]!);
    // (It lands between two pictures, and is already through in this one.)
    const over = clock.at || left > 0 ? 0 : Math.max(0, Math.min(dt, dt - this.left));
    this.left = left;
    this.at = clock.at !== null;
    if (this.fresh) {
      const whole = left + dt;
      this.joinFrom(-whole, whole + row!.times[0]!, whole * LEAVES_IT);
    }
    // Whom it is at moves meanwhile: the aim goes after them, a stick's the closer the sooner it lands (or
    // the picture it lands in has all that is left to do).
    const closer = this.isBare ? 0 : (2 * dt) / (left + dt);
    const after = this.fresh ? 1 : 1 - Math.exp(-30 * dt - closer);
    this.fresh = false;
    for (let i = 0; i < N; i++) led[i]! += (lands[i]! - row!.lands[i]! - led[i]!) * after;
    // (One who runs in comes to the stick: arm and back reach out for them only as they get there. The
    // arm went round at full length, and the hand went as much faster.)
    const waitsFor = Math.min(1, (clock.at?.runs ?? 0) / RUNS) * Math.min(1, left / REACHES_IN);
    if (!this.isBare && waitsFor > 0)
      for (const c of REACHES) if (led[c]! > 0) led[c]! *= 1 - waitsFor;
    this.goOn(-left, dt - over);
    // (Backing off, they stay behind for it evenly, and only slow down. All at once they went back.)
    if (this.backs && this.isBare) {
      const { stayed, gone } = this;
      const share = gone / (gone + pace * left + 1e-6);
      this.x[AHEAD] = stayed + (this.lands[AHEAD]! - stayed) * share;
    }
    if (left > 0) return;
    this.since = 0;
    if (over > 0) this.comeBack(over);
  }
  /** It may be another blow yet: the button is still down. */
  private early = false;
  /** The press is held on: it stays drawn back, and sinks into it for so long already (s). */
  private drawn = false;
  private sinks = 0;
  /** Its first frame. */
  private fresh = false;
  /** The foot that comes through with this blow. */
  private steps: 0 | 1 = 0;
  private waits = false;
  /** So long it has lain on them, waiting for the word that it has hit (s). */
  lain = 0;
  /** There is somebody it is at. */
  private at = false;
  /** Until it lands (s), as it was reckoned last. */
  private left = Infinity;
  /** Where the hips were as the blow began, and how far from there they get by the time it lands (m). */
  private hipsFrom = 0;
  private hipsGo = 0;
  /** How far off whom a fist goes for will be (m). */
  private farOff = 0;
  /** It walks backwards, away from whom it faces: so far since the blow began (m). */
  private backs = false;
  private gone = 0;
  /** How far ahead of the body the hips were drawn as it began (m). */
  private stayed = 0;
  /** Where it was a frame ago. */
  private readonly wasAt = new Vector3();
  private readonly went = new Vector3();
  /** It makes off from them, and how long it has stood still since (s). */
  private leaves = false;
  private paused = 0;
  /** Which way whom it strikes stands (rad): the feet step round to it. */
  private faces = 0;
  /** How much further round than that they have to go, for the body has yet to turn to it (rad). */
  private heads = 0;

  /** The bearing it was last told, and which way that was in the world (rad). */
  private told = NaN;
  private toldWay = 0;

  /**
   * Which way it is to them now (rad). Once a blow is known to land its bearing is told no more, and
   * the body goes on turning to them: it is kept in the world.
   */
  private bearingOf(told: number): number {
    if (told !== this.told) {
      this.told = told;
      this.toldWay = this.faced + told;
    }
    return Math.atan2(Math.sin(this.toldWay - this.faced), Math.cos(this.toldWay - this.faced));
  }

  /** Which way whom it strikes stands, as they are drawn (rad). */
  private wayTo(at: BlowClock['at'], trunk: Trunk | null): number {
    if (!trunk) return this.bearingOf(at!.bearing);
    v.setFromMatrixPosition(trunk.hips.matrixWorld).sub(this.root.getWorldPosition(here));
    v.applyQuaternion(q.copy(rootTurn).invert());
    return Math.atan2(-v.x, -v.z);
  }
  /** What leads the blow onto its target as it lands: each channel's difference from the recorded. */
  private readonly led = new Float64Array(N);
  /** The body's difference from the blow as it joined it, its speed, how old that is, and how long it lasts (s). */
  private readonly gap = new Float64Array(N);
  private readonly gapGoes = new Float64Array(N);
  private gapAge = 0;
  private gapLasts = 1;
  private restLasts = 1;

  /** The recorded blow `t` s after it lands, to `to`, and its speed to `speed`; on guard once it is over. */
  private recorded(t: number): void {
    const { to, speed, row } = this;
    if (!row || t >= this.through) {
      to.set(row?.ready ?? READY_ROW);
      speed.fill(0);
      return;
    }
    const { times } = row;
    let k = 0;
    while (k < times.length - 2 && t > times[k + 1]!) k++;
    const h = times[k + 1]! - times[k]!;
    const u = Math.max(0, Math.min(1, (t - times[k]!) / h));
    const u2 = u * u;
    const u3 = u2 * u;
    const [a, b] = [row.at[k]!, row.at[k + 1]!];
    const [m, n] = [row.speed[k]!, row.speed[k + 1]!];
    const goes = t < times[0]! ? 0 : 1;
    for (let i = 0; i < N; i++) {
      to[i] =
        a[i]! * (2 * u3 - 3 * u2 + 1) +
        b[i]! * (3 * u2 - 2 * u3) +
        h * (m[i]! * (u3 - 2 * u2 + u) + n[i]! * (u3 - u2));
      speed[i] =
        goes *
        (((b[i]! - a[i]!) * (6 * u - 6 * u2)) / h +
          m[i]! * (3 * u2 - 4 * u + 1) +
          n[i]! * (3 * u2 - 2 * u));
    }
    if (!row.plan.bare) {
      if (t > 0) this.legsRise(t, row);
      return;
    }
    // Drawn back, it goes on into its knees and its back for as long as it has to wait: slower and
    // slower while the button is held, and evenly up to where the heavy one is wholly loaded.
    const early = times[0]! - t;
    const { loads } = row;
    const yet = loads && early > 0 ? Math.min(1, early / LOADS_FOR) : 0;
    const more = 1 - Math.exp(-this.sinks / SINKS_IN);
    if (yet === 0 && more === 0) return;
    for (let i = 0; i < N; i++) {
      to[i]! += SINKS_BY[i]! * more;
      if (!loads) continue;
      to[i]! -= loads[i]! * yet;
      if (yet > 0 && yet < 1) speed[i]! += loads[i]! / LOADS_FOR;
    }
  }

  /** The legs do not wait for the stick: they come up while it still goes through. */
  private legsRise(t: number, row: Row): void {
    const { to, speed } = this;
    const last = row.plan.comes === 0;
    const lasts = last ? RISE_LASTS.overhead : RISE_LASTS.across;
    const u = Math.min(1, t / lasts);
    const part = u * u * (3 - 2 * u);
    for (const i of LEGS) {
      // (Off both planted feet the hips go up, and back only over the middle of them: the front one was
      // dragged after them.)
      const by = (row.ready[i]! - to[i]!) * (i === AHEAD && last ? OVER_BOTH : 1);
      to[i]! += by * part;
      speed[i] = speed[i]! * (1 - part) + (by * 6 * u * (1 - u)) / lasts;
    }
  }

  /** How much of the aim there is, `t` s after it lands. */
  private aims(t: number): number {
    if (t >= this.through) return 0;
    const u = Math.max(0, Math.min(1, t < 0 ? 1 + t / AIMS : 1 - t / LETS_GO));
    return u * u * (3 - 2 * u);
  }

  /**
   * From here on the body goes over into what is recorded from `t` on, in `lasts` s; in up to `most`
   * where the stick has too far to go for that: it is then drawn back less far.
   */
  private joinFrom(t: number, lasts: number, most: number): void {
    const { x, dx, gap, gapGoes, to, speed, led } = this;
    this.recorded(t);
    const aims = this.aims(t);
    for (let i = 0; i < N; i++) {
      gap[i] = x[i]! - to[i]! - led[i]! * aims;
      gapGoes[i] = dx[i]! - speed[i]!;
    }
    this.gapAge = 0;
    // How far fist and stick go round and up, with the whole arm and the stick to swing.
    const arm = Math.hypot(gap[CHEST]! + gap[ARM]!, gap[ARM_UP]!) * this.reach;
    const stick = Math.hypot(gap[CHEST]! + gap[STICK]!, gap[STICK_UP]!) * this.length;
    const takes = (1.5 * (arm + stick)) / GOES_AT;
    this.gapLasts = Math.max(JOINS_IN, lasts, Math.min(most, takes));
    this.restLasts =
      this.isBare || this.row?.plan.comes !== 0
        ? this.gapLasts
        : Math.max(this.gapLasts, Math.min(most, takes * REST_TAKES));
  }

  /** The body at `t` s after the blow lands, `dt` s on: as recorded, led, and what is left of the join. */
  private goOn(t: number, dt: number): void {
    const { x, dx, gap, gapGoes, to, led } = this;
    this.gapAge += dt;
    const inFirst = Math.min(PULLS_IN, this.gapLasts);
    const isOut = !this.isBare && this.since > 0 && this.since >= this.through;
    this.recorded(t);
    const aims = this.aims(t);
    for (let i = 0; i < N; i++) {
      const was = x[i]!;
      const turns = i === CHEST || i === HIPS;
      const lasts =
        i === ARM_OUT && this.isBare
          ? inFirst
          : turns
            ? this.gapLasts
            : isOut && (i === DOWN || i === AHEAD)
              ? Math.min(this.restLasts, LEGS_HOME)
              : this.restLasts;
      const gone = Math.min(1, this.gapAge / lasts);
      const left = gone < 1 ? onward(gap[i]!, gapGoes[i]!, 0, lasts, gone) : 0;
      x[i] = to[i]! + led[i]! * aims + left;
      if (i === AHEAD && this.backs && this.isBare) x[i] = Math.max(x[i]!, was - COMES_ALONG * dt);
      else if (i === AHEAD && t < -DRAWS_BACK_UNTIL) x[i] = Math.max(x[i]!, was - DRAWS_BACK * dt);
      if (dt > 1e-6) dx[i] = (x[i]! - was) / dt;
    }
    const hips = this.overFeet(x[AHEAD]!, dt);
    if (dt > 1e-6) dx[AHEAD]! += (hips - x[AHEAD]!) / dt;
    x[AHEAD] = hips;
    // (Where the feet go is by where the hips will be.)
    to[AHEAD] = this.since < 0 ? this.lands[AHEAD]! : t < this.through ? x[AHEAD]! : 0;
  }

  /** Where it goes through to, and how long after it lands (s). */
  private readonly past = new Float64Array(N);
  private through = 0;
  /** How far round it goes from the first it hit (rad). */
  private round = 0;

  /** It goes on round to somebody `at` (rad to the left) who stands further on in its way. */
  private goesRound(at: number | undefined): void {
    if (at === undefined || this.since < 0) return;
    const { past, lands } = this;
    const { comes } = this.row!.plan;
    const by = Math.atan2(Math.sin(at - this.faces), Math.cos(at - this.faces)) + comes * PAST;
    if (comes === 0 || by * comes <= PAST || by * comes <= this.round * comes) return;
    const before = this.round;
    this.round = by;
    if (before === 0) for (let i = 0; i < N; i++) this.dx[i]! *= SWEEPS;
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
    // (The hips drive it round: the one in the middle stands furthest from the shoulder.)
    const drives = Math.min(DRIVES_MOST, DRIVES - 0.7 * lands[AHEAD]!);
    past[AHEAD] = lands[AHEAD]! + Math.max(0, drives);
    this.through = Math.max(
      before === 0 ? 0 : this.through,
      this.since + Math.abs(by - before) / ROUND,
    );
  }

  /** Through what it hit, and back on guard. */
  private comeBack(dt: number): void {
    const { past, through, to } = this;
    let step = dt;
    if (this.since < through) {
      const t = through - this.since;
      if (this.round !== 0) {
        // Round to the others in its way.
        to.set(past);
        this.speed.fill(0);
        const go = Math.min(step, t);
        const out = [this.x[ARM_OUT]!, this.dx[ARM_OUT]!] as const;
        this.along(go, t);
        // The arm is out before it gets to them, and not only at the end of its way.
        const soon = Math.max(go, Math.min(t, STRETCHES_IN - this.since));
        this.x[ARM_OUT] = onward(out[0], out[1], past[ARM_OUT]!, soon, go / soon);
        this.dx[ARM_OUT] = onwardSpeed(out[0], out[1], past[ARM_OUT]!, soon, go / soon);
        this.since += go;
        step -= go;
      } else {
        // (Nothing in its way: it does not slow down.)
        const off = !this.at ? 1 : this.isBare ? SNAPS_OFF : COMES_OFF;
        const rate = off + (1 - off) * Math.min(1, this.since / GETS_GOING);
        const go = Math.min(step, t / rate);
        this.since += go * rate;
        if (this.since > through - 1e-6) this.since = through - 1e-6;
        this.goOn(this.since, go);
        step -= go;
        if (this.since >= through - 2e-6) this.since = through;
      }
      if (this.since < through - 1e-6) return;
      this.since = through;
      this.joinFrom(through, COMES_BACK, COMES_BACK);
    }
    if (step <= 0) return;
    this.faces *= Math.exp(-6 * dt);
    this.heads *= Math.exp(-6 * dt);
    this.since += step;
    this.goOn(this.since, step);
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

  /**
   * It will not reach whom it is meant for: it goes through the air before them, at the height they
   * have. At the height of a chest it passed right over one bent double, as if it had to hit.
   */
  private fallsShort(trunk: Trunk): void {
    const { lands } = this;
    low.setFromMatrixPosition(trunk.hips.matrixWorld);
    high.setFromMatrixPosition(trunk.head.matrixWorld);
    // (Not after one on the ground.)
    if (high.y - here.y < LIES_BELOW) return;
    aim.copy(low).lerp(high, 0.72).sub(here).applyQuaternion(q.copy(rootTurn).invert());
    const round = Math.max(-0.9, Math.min(0.9, Math.atan2(-aim.x, -aim.z)));
    this.faces = round;
    lands[CHEST]! += round * 0.75;
    lands[HIPS]! += round * 0.5;
    this.shoulderOf(lands, shoulder).add(this.offRoot);
    const down = Math.max(-0.9, Math.min(0.9, (aim.y - shoulder.y) / (this.reach + this.length)));
    lands[ARM_UP] = Math.min(lands[ARM_UP]!, Math.asin(down));
    lands[STICK_UP] = Math.min(lands[STICK_UP]!, Math.asin(down));
  }

  /** Where the body has to be for the stick to be on the target as it lands, to `lands`. */
  private meets(clock: BlowClock, pace: number): void {
    const { lands, row } = this;
    lands.set(row!.lands);
    // (A fist goes for whoever is before it, in reach or not: running at one another they meet, and
    // the sim's word that it hits comes with the fist already there.)
    const meant = row!.plan.bare && !clock.at ? clock.passes : null;
    if (!clock.at && !meant) {
      if (clock.passes) this.fallsShort(clock.passes);
      return;
    }
    // The target from the root, in its frame (x right, z back).
    const trunk = meant ?? clock.trunk;
    if (trunk) {
      low.setFromMatrixPosition(trunk.hips.matrixWorld);
      high.setFromMatrixPosition(trunk.head.matrixWorld);
      aim
        .copy(low)
        .lerp(high, row!.plan.at ?? 0.72)
        .sub(here);
      aim.applyQuaternion(q.copy(rootTurn).invert());
    } else {
      const { distance } = clock.at!;
      const bearing = this.bearingOf(clock.at!.bearing);
      aim.set(-Math.sin(bearing) * distance, 1.25, -Math.cos(bearing) * distance);
    }
    aim.y = Math.min(this.hipsAt.y + 0.62, Math.max(this.hipsAt.y - 0.25, aim.y));
    // A dog, or somebody a step below: knees and back take it down to them.
    const height = clock.at?.height;
    if (height !== undefined) {
      aim.y = height;
      const deep = Math.min(1, Math.max(0, this.hipsAt.y + 0.2 - height));
      lands[DOWN]! += KNEELS * deep;
      lands[LEAN]! += STOOPS * deep;
    }
    // The sim still carries the body on until then.
    const flat = Math.hypot(aim.x, aim.z);
    const walks = pace * clock.left;
    const closes = this.backs ? -walks : Math.max(0, Math.min(flat - 0.7, walks));
    // (So do they: at one who runs in it is aimed where they will be, not where they are.)
    // (Walking away from them it stays where they are: aimed nearer, the hips went 15 cm back to them.)
    const until = clock.left + (clock.at?.behind ? this.picture : 0);
    const runs = this.backs
      ? 0
      : Math.max(0, Math.min(flat - closes - 0.7, (clock.at?.runs ?? 0) * until));
    const d = Math.max(0.35, flat - closes - runs);
    this.runs = runs;
    const round = Math.max(-0.9, Math.min(0.9, Math.atan2(-aim.x, -aim.z)));
    this.faces = round;
    lands[CHEST]! += round * 0.75;
    lands[HIPS]! += round * 0.5;
    if (row!.plan.bare) {
      if (!this.pressing) this.farOff = Math.max(this.farOff, d);
      this.punches(clock, trunk?.skin, d, round);
      return;
    }
    // Across, the stick's side meets their flank; from above, it comes down on the shoulder.
    const comes = row!.plan.comes;
    if (height === undefined) {
      const above = comes === 0 ? ABOVE : (row!.plan.above ?? 0);
      aim.y = Math.min(this.hipsAt.y + 0.62 + (row!.plan.above ?? 0), aim.y + above);
      // On the walk no knee takes it down to one who is bent double: it lands at chest height.
      // (But never over the head of one who is bent lower than that.)
      if (comes !== 0) {
        const chest = this.hipsAt.y + WALKS_HIGH * (1 - this.legs);
        const over = trunk ? Math.max(0, chest - (high.y - here.y - UNDER_HEAD)) : 0;
        // (One who ducks in a blow of his own may be up again by then: it counts the more the nearer.)
        const near = Math.max(0, Math.min(1, 1 - clock.left / DUCKS));
        aim.y = Math.max(aim.y, chest - over * near);
      }
    }
    // The hips take up what an arm at ease does not reach.
    let s = this.length - SHORT_OF_END;
    const ease = this.reaches(AT_EASE, s);
    const { hipsFrom, hipsGo } = this;
    let near = d - (comes === 0 ? 0.13 : NEARER);
    let flank = comes === 0 ? BESIDE : comes * (FLESH + this.wide);
    // They go in with the blow as recorded as well, as long as the arm is not cramped by it.
    // (Close by it bends further before the hips give way for it.)
    const leads = height === undefined ? (row!.plan.leads ?? LEADS) : LEADS;
    const room = near - leads;
    const out = room - this.reaches(row!.plan.bent ?? BENT, s);
    const close = Math.min(CLOSE_BY, room - this.reaches(BENT, s));
    // (The wrist gives before the body leans away, but for somebody chest to chest.)
    // (Nor for a dog: the arm has the way down to it to go as well.)
    const leans = comes === 0 || height !== undefined;
    const stays = leans ? HIPS_LEAST : Math.min(CLOSE_BY, HIPS_LEAST + (room - 0.5) * 1.4);
    const goes = Math.min(lands[AHEAD]!, Math.max(out, close, stays));
    const needs = Math.max(goes, near - leads - ease);
    const ahead = Math.max(HIPS_LEAST, Math.min(HIPS_MOST, needs));
    lands[AHEAD] = Math.max(hipsFrom - hipsGo, Math.min(hipsFrom + hipsGo, ahead));
    // Too far for that: it is the end of the stick that catches them, on the near side.
    const lacks = near - leads - ease - lands[AHEAD]! - EASES;
    if (this.pressing) {
      const over = comes === 0 ? 1 : 0;
      lands[AHEAD]! += PRESS_AHEAD;
      lands[DOWN]! += PRESS_DOWN[over];
      lands[LEAN]! += PRESS_LEAN[over];
      lands[CHEST]! += comes * PRESS_ROUND;
      lands[HIPS]! += comes * PRESS_ROUND;
    }
    if (lacks > 0) {
      const k = Math.min(1, lacks / (SHORT_OF_END + FLESH));
      s += (SHORT_OF_END - 0.02) * k;
      near -= (comes === 0 ? 0.06 : FLESH + 0.03) * k;
      flank *= Math.sqrt(1 - k * k);
    }
    this.lies = s;
    // The shoulder then.
    const c = lands[CHEST]!;
    this.shoulderOf(lands, shoulder).add(this.offRoot);
    const { x: sx, y: sy } = shoulder;
    const sz = -shoulder.z;
    // From the shoulder to where it lands: right, up, ahead.
    // (The palm sits beside the wrist: which side of it goes with the way the stick points.)
    const off = end.copy(this.off).applyQuaternion(this.stickTurn(lands));
    const px = -Math.sin(round) * near + Math.cos(round) * flank - sx - off.x;
    const pz = Math.cos(round) * near + Math.sin(round) * flank - sz + off.z;
    const py = aim.y - sy - off.y;
    const rises = row!.plan.rises ?? (this.legs < 0.5 ? WALKS_RISES : undefined);
    if (rises !== undefined && comes !== 0) {
      // (Down at a dog it slopes with the arm, a little flatter.)
      const slopes = Math.asin(Math.max(-1, Math.min(1, py / (Math.hypot(px, py, pz) || 1))));
      const points = height === undefined ? rises * D : slopes + FLATTER;
      this.reachesUp(px, py, pz, s, points, comes);
      this.feels(clock, near, flank, comes, round, s);
      return;
    }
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
    this.feels(clock, near, flank, comes, round, s);
  }

  /**
   * The empty fist: the hips go in as far as the arm needs to be out as the blow wants it, and the
   * knuckles stop at the skin, on the side of them it comes from.
   */
  private punches(clock: BlowClock, skin: Trunk['skin'], d: number, round: number): void {
    const { lands, row } = this;
    if (this.wide <= 0) this.wide = FACE;
    const [right, up] = row!.plan.from ?? STRAIGHT_ON;
    const side = right * D - round;
    // From them to where the fist comes from, in the root's frame.
    from.set(
      Math.sin(side) * Math.cos(up * D),
      Math.sin(up * D),
      Math.cos(side) * Math.cos(up * D),
    );
    if (clock.left < FEELS && skin && !this.pressing) {
      if (!this.looking) skin.pose();
      v.set(-Math.sin(round) * d, aim.y, -Math.cos(round) * d)
        .applyQuaternion(rootTurn)
        .add(here);
      outward.copy(from).applyQuaternion(rootTurn);
      this.wide = skin.clears(v, outward, 0, DEEPEST, CLOSE);
    }
    from.multiplyScalar(this.wide);
    from.x -= Math.sin(round) * d;
    from.y += aim.y;
    from.z -= Math.cos(round) * d;
    const s = this.length;
    this.lies = s;
    if (this.pressing) {
      // (The hips stay where they were found to have to be.)
      lands[AHEAD] = this.x[AHEAD]!;
      lands[CHEST]! += PRESS_FIST;
      lands[HIPS]! += PRESS_FIST;
    }
    const { hipsFrom, hipsGo } = this;
    // (Nor behind where the front foot, once it stands, lets them be.)
    const stands = this.stood && !this.backs && this.legs > 0.99;
    const onFeet =
      stands && this.stepping[this.front]! < 0
        ? this.frontAt - this.behindFront(lands[DOWN]!)
        : HIPS_LEAST;
    const least = Math.max(HIPS_LEAST, hipsFrom - hipsGo, onFeet);
    // (Whoever walks away from them stops for it at most: it does not pull them back.)
    const holds = this.backs
      ? Math.max(0, hipsFrom) + this.gone + this.carried * clock.left
      : Infinity;
    const most = Math.min(HIPS_AFTER_A_FIST, hipsFrom + hipsGo, holds);
    const whole = (row!.plan.out ?? STRAIGHT) * this.reach + s;
    // (Where the shoulder is goes with the hips: it is found in a few goes.)
    for (let i = 0; i < 3; i++) {
      this.shoulderOf(lands, shoulder).add(this.offRoot);
      const off = end.copy(this.off).applyQuaternion(this.stickTurn(lands));
      const px = from.x - shoulder.x - off.x;
      const py = from.y - shoulder.y - off.y;
      const pz = -from.z + shoulder.z + off.z;
      const line = Math.atan2(-px, pz) - lands[CHEST]!;
      lands[ARM] = lands[STICK] = line;
      const far = Math.hypot(px, py, pz);
      lands[ARM_UP] = lands[STICK_UP] = Math.asin(Math.max(-1, Math.min(1, py / (far || 1))));
      const long = Math.max(NEAREST * this.reach, Math.min(FURTHEST * this.reach, far - s));
      lands[ARM_OUT] = long / this.reach;
      if (i < 2 && !this.pressing) {
        const goes = lands[AHEAD]! + far - whole;
        lands[AHEAD] = Math.max(least, Math.min(most, goes));
        if (stands && i === 0) lands[DOWN]! += this.kneesGive(lands[AHEAD], lands[DOWN]!);
        // (Whoever is far to one side of the way ahead: at the end of that, the hips go to their side.)
        if (!this.backs && goes > most && i === 1) {
          const beside = Math.max(0, Math.min(1, (Math.abs(round) - 0.25) / 0.25));
          const by = beside * Math.min(SIDEWAYS, goes - most);
          lands[ASIDE]! += Math.max(-by, Math.min(by, px));
        }
        // (Where the hips may not follow, the back goes in after them.)
        if (this.backs && goes > most && i === 0)
          lands[LEAN]! += Math.min(BENDS_AFTER, (goes - most) / 0.5);
      }
    }
  }

  /** The arm out to hold the stick up at `e` (rad) with `s` m of it to where it lands: over the ground they make the triangle. */
  private reachesUp(px: number, py: number, pz: number, s: number, e: number, comes: number): void {
    const { lands } = this;
    const high = py - s * Math.sin(e);
    const over = s * Math.cos(e);
    const far = Math.hypot(px, pz);
    const least = Math.max(NEAREST * this.reach, Math.abs(high) + 0.05);
    const out = Math.hypot(Math.max(0, this.arm(far, over)), high);
    const long = Math.max(least, Math.min(FURTHEST * this.reach, out));
    const flat = Math.sqrt(Math.max(1e-4, long * long - high * high));
    const cos = (flat * flat + far * far - over * over) / (2 * flat * far || 1);
    const cosIn = (over * over + far * far - flat * flat) / (2 * over * far || 1);
    const line = Math.atan2(-px, pz) - lands[CHEST]!;
    lands[ARM_OUT] = long / this.reach;
    lands[ARM] = line + Math.acos(Math.max(-1, Math.min(1, cos))) * comes;
    lands[ARM_UP] = Math.asin(Math.max(-1, Math.min(1, high / long)));
    lands[STICK] = line - Math.acos(Math.max(-1, Math.min(1, cosIn))) * comes;
    lands[STICK_UP] = e;
  }

  private feels(
    clock: BlowClock,
    near: number,
    flank: number,
    comes: number,
    round: number,
    s: number,
  ): void {
    const skin = clock.trunk?.skin;
    if (comes !== 0 && clock.left < FEELS && skin && !this.pressing)
      this.feel(skin, near, flank - comes * this.wide, comes, round, s);
  }

  /** How far from the shoulder the stick lands `s` m along it, the arm out to this share (m). */
  private reaches(share: number, s: number): number {
    const arm = share * this.reach;
    return Math.sqrt(arm * arm + s * s + 2 * arm * s * Math.cos(WRIST));
  }

  /** How much further out than a trunk's side the stick meets them: an arm hangs there, or a coat (m). */
  private wide = 0;
  /** Lays the stick along their skin as it is to land, and out from it until it is on it, not in it. */
  private feel(
    skin: BodySkin,
    near: number,
    flank: number,
    comes: number,
    round: number,
    s: number,
  ): void {
    // (In the picture that shows it, it looks again and again: they do not move meanwhile.)
    if (!this.looking) skin.pose();
    // (Much as it lay last: the way it points hardly turns with where it lies.)
    q.setFromAxisAngle(UP, this.lands[CHEST]!).premultiply(rootTurn);
    points(this.lands[STICK]!, this.lands[STICK_UP]!, q, way);
    const across = Math.cos(round);
    const along = -Math.sin(round);
    // (Their skin is still where they are drawn.)
    const there = near + this.runs;
    v.set(along * there + across * flank, aim.y, -across * there + along * flank);
    v.applyQuaternion(rootTurn).add(here);
    outward.set(across * comes, 0, along * comes).applyQuaternion(rootTurn);
    // Out from point to point until none of them has to go any further.
    this.wide = NARROWEST;
    for (let i = 0, clear = 0; clear < FEELERS && this.wide < WIDEST; i = (i + 1) % FEELERS) {
      end.copy(v).addScaledVector(way, this.length - s - (i * this.length * 0.75) / FEELERS);
      const wide = skin.clears(end, outward, this.wide, WIDEST, CLOSE);
      clear = wide > this.wide ? 1 : clear + 1;
      this.wide = wide;
    }
  }

  /** Where these numbers have the shoulder that strikes, in the root's frame (x right, z back). */
  private shoulderOf(x: Float64Array, out: Vector3): Vector3 {
    const n = this.links.length;
    this.trunkTurns(x);
    out.set(x[ASIDE]!, this.settles - x[DOWN]!, -x[AHEAD]!).add(this.hipsAt);
    for (let i = 0; i < n; i++) {
      turned.copy(hipsTurn).slerp(chestTurn, i / (n - 1));
      out.add(pole.copy(this.links[i]!).applyQuaternion(turned));
    }
    return out;
  }

  /** The hips' turn and the chest's by these numbers, in the root's frame. */
  private trunkTurns(x: Float64Array): void {
    hipsTurn.setFromAxisAngle(UP, x[HIPS]!);
    hipsTurn.multiply(q.setFromAxisAngle(LEFTWARD, x[HIP_LEAN]!));
    hipsTurn.multiply(q.setFromAxisAngle(AHEADWARD, x[HIP_TILT]!));
    chestTurn.setFromAxisAngle(UP, x[CHEST]!);
    chestTurn.multiply(q.setFromAxisAngle(LEFTWARD, x[LEAN]!));
    chestTurn.multiply(q.setFromAxisAngle(AHEADWARD, x[TILT]!));
  }

  /** How far the stick is drawn from where these numbers reckon it (m, as the stick points). */
  private readonly off = new Vector3();
  /** ... and its shoulder (m, in the root's frame). */
  private readonly offRoot = new Vector3();
  /** Where along the stick it lands (m from the fist). */
  private lies = 0.5;
  private reckon(): void {
    const { shown: x, off, bones } = this;
    const c = x[CHEST]!;
    const s = this.lies;
    q.setFromAxisAngle(UP, c);
    points(x[ARM]!, x[ARM_UP]!, q, v).multiplyScalar(x[ARM_OUT]! * this.reach);
    v.addScaledVector(points(x[STICK]!, x[STICK_UP]!, q, way), s);
    // On the walk the hips are where its legs carry them.
    this.shoulderOf(x, shoulder);
    v.add(shoulder);
    bones.right[0]
      .getWorldPosition(this.offRoot)
      .sub(here)
      .applyQuaternion(p.copy(rootTurn).invert());
    this.offRoot.sub(shoulder);
    v.add(this.offRoot);
    const hand = bones.right[2];
    off.copy(this.grip.point).applyMatrix4(hand.matrixWorld);
    way.copy(this.axis).transformDirection(hand.matrixWorld);
    off.addScaledVector(way, s).sub(here).applyQuaternion(p.copy(rootTurn).invert()).sub(v);
    off.applyQuaternion(this.stickTurn(x).invert());
  }

  /** The way the stick points by these numbers, as a turn. */
  private stickTurn(x: Float64Array): Quaternion {
    turned.setFromAxisAngle(UP, x[CHEST]! + x[STICK]!);
    return turned.multiply(q.setFromAxisAngle(LEFTWARD, -x[STICK_UP]!));
  }

  /** How long the arm is for the wrist at its angle and the stick on a target `far` away (m). */
  private arm(far: number, s: number): number {
    const c = s * Math.cos(WRIST);
    return -c + Math.sqrt(Math.max(0, c * c + far * far - s * s));
  }

  /** The stick's length past the fist (m). */
  stick = 0.6;
  /** ... or how far the knuckles are past the middle of an empty one. */
  get length(): number {
    return this.isBare ? KNUCKLES : this.stick;
  }

  private isBare = false;
  /** How far the empty hand has closed (0..1). */
  private clenched = 0;
  /** It strikes with the empty hand. */
  get bare(): boolean {
    return this.isBare;
  }
  private holds(nothing: boolean): void {
    this.isBare = nothing;
    this.axis = nothing ? this.grip.along : this.grip.axis;
  }

  /** Take the body as it is drawn: every channel from the bones (its speed from the frame before). */
  take(motion: string): void {
    this.holds(ROWS.get(motion)?.plan.bare === true);
    this.x.set(this.bare ? FISTS_ROW : READY_ROW);
    this.clenched = 0;
    this.had = 0;
    // (Its sway on guard is not in that pose: left over from the last fight, it dropped the hips 3 cm.)
    this.alive = 0;
    this.dx.fill(0);
    const { bones, x } = this;
    this.root.getWorldQuaternion(rootTurn);
    p.copy(rootTurn).invert();
    const yawOf = (b: Object3D, stands: Quaternion): number => {
      b.getWorldQuaternion(q).premultiply(p).multiply(turned.copy(stands).invert());
      v.copy(AHEADWARD).applyQuaternion(q);
      return Math.atan2(-v.x, -v.z);
    };
    const tips = (yaw: number, lean: number, tilt: number, b: Object3D, stands: Quaternion) => {
      x[yaw] = yawOf(b, stands);
      x[lean] = Math.asin(Math.max(-1, Math.min(1, -v.y)));
      // What is left of the turn is about the way it faces.
      hipsTurn.setFromAxisAngle(UP, x[yaw]!);
      hipsTurn.multiply(turned.setFromAxisAngle(LEFTWARD, x[lean]!)).invert().multiply(q);
      const by = 2 * Math.atan2(-hipsTurn.z, hipsTurn.w);
      x[tilt] = Math.atan2(Math.sin(by), Math.cos(by));
    };
    tips(HIPS, HIP_LEAN, HIP_TILT, bones.hips, this.stands[0]!);
    tips(CHEST, LEAN, TILT, bones.spine.at(-1)!, this.stands[bones.spine.length]!);
    this.root.getWorldPosition(here);
    bones.hips.getWorldPosition(v).sub(here).applyQuaternion(p).sub(this.hipsAt);
    x[AHEAD] = -v.z;
    x[ASIDE] = v.x;
    // (The body stands on the ground by now, lower than the sim has it: it does not go down again.)
    this.settles = this.rises(here.x, here.z);
    x[DOWN] = this.settles - v.y;
    p.setFromAxisAngle(UP, -x[CHEST]!).multiply(turned.copy(rootTurn).invert());
    chestTurn.setFromAxisAngle(UP, x[CHEST]!).premultiply(rootTurn);
    const arm = (a: Arm, round: number, up: number, out: number, bends: number, side: number) => {
      a[0].getWorldPosition(shoulder);
      a[2].getWorldPosition(wrist).sub(shoulder);
      a[1].getWorldPosition(elbow).sub(shoulder);
      end.copy(wrist).normalize();
      this.hangs(Math.asin(Math.max(-1, Math.min(1, end.y))), side).projectOnPlane(end);
      elbow.projectOnPlane(end);
      // (Stretched out it has none to speak of.)
      const sure = Math.min(1, elbow.length() / 0.06);
      hand.crossVectors(pole, elbow);
      x[bends] = Math.atan2(hand.dot(end), pole.dot(elbow)) * sure;
      x[out] = wrist.length() / this.reach;
      wrist.applyQuaternion(p).normalize();
      x[round] = Math.atan2(-wrist.x, -wrist.z);
      x[up] = Math.asin(wrist.y);
    };
    arm(bones.right, ARM, ARM_UP, ARM_OUT, ELBOW, 1);
    arm(bones.left, LEFT, LEFT_UP, LEFT_OUT, LEFT_ELBOW, -1);
    v.copy(this.axis).transformDirection(bones.right[2].matrixWorld).applyQuaternion(p);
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
    // (Where a hit or its guard had the feet, which the pose under those knows nothing of: read from
    // that one they were under the body in one picture, 0.3 m on.)
    for (let i = 0; i < 2; i++) {
      this.rig.legs[i]![2].getWorldPosition(this.drew[i]!);
      this.drewToe[i] = this.drawnToe(i);
    }
    this.fromDrawn = true;
  }

  /** Foot `i` turns by `by` (rad) where it stands: round its ball, which stays where it is. */
  private pivot(i: 0 | 1, by: number): void {
    this.yaw[i]! += by;
    if (!this.isBare || this.stepping[i]! >= 0) return;
    const now = this.yaw[i]! + this.splay[i]!;
    const was = now - by;
    this.feet[i].x += BALL * (Math.sin(now) - Math.sin(was));
    this.feet[i].z += BALL * (Math.cos(now) - Math.cos(was));
  }

  /** So long after a blow is through its feet stay where they are (s). */
  private standsFor(): number {
    if (this.isBare) return STANDS;
    return this.row?.plan.comes === 0 ? STICK_STANDS.overhead : STICK_STANDS.across;
  }

  /** Where the feet were drawn as it took the body (world), and which way they pointed (rad). */
  private readonly drew = [new Vector3(), new Vector3()] as const;
  private readonly drewToe = new Float64Array(2);
  private fromDrawn = false;

  /** The feet: which steps, and where it is on its way. */
  private walkFeet(dt: number, left: number, pace: number): void {
    this.carried = pace;
    const { feet, goes, stepping, takes, yaw, turns } = this;
    if (!this.stood || this.legs < 0.05) {
      // (Out of a walk they are where that one has them in this picture.)
      const drawn = this.fromDrawn && !this.stood && pace < STANDS_AT;
      this.fromDrawn = false;
      for (let i = 0; i < 2; i++) {
        if (drawn) feet[i]!.copy(this.drew[i]!);
        else this.rig.legs[i]![2].getWorldPosition(feet[i]!);
        feet[i]!.y = drawn ? Math.max(here.y, feet[i]!.y - this.ankle[i]!) : here.y;
        // (As it is drawn: put down turned out all at once, it slid round under the leg.)
        yaw[i] = !this.isBare ? this.toe(i) : drawn ? this.drewToe[i]! : this.drawnToe(i);
        stepping[i] = -1;
      }
      this.stood = true;
    }
    // (With bare fists it goes when the hips do. Any sooner the leg does not get there, and it hung
    // in the air for as long as the blow was drawn back.)
    const downBy = this.isBare ? DOWN_BY : STAMPS_BY;
    const yet = this.isBare && this.since < 0 && (this.early || left > FIST_STRIDE + DOWN_BY);
    if (this.goesOut && !yet && left > 2 * downBy) {
      // (Whatever its foot was at, it now goes out to them, for as long as there is.)
      const i = this.steps;
      stepping[i] = takes[i] = left - downBy;
      stepping[1 - i] = -1;
      goes[i].set(0, 0, 0);
      turns[i] = 0;
      this.strode = true;
    }
    if (!yet) this.goesOut = false;
    // (It comes down with the blow, though that takes a little longer than it looked.)
    if (this.planted && this.since < 0 && stepping[this.steps]! >= 0) {
      const lasts = Math.max(stepping[this.steps]!, left - downBy);
      takes[this.steps]! += lasts - stepping[this.steps]!;
      stepping[this.steps] = lasts;
    }
    // The chest takes the feet round with it: they turn on the spot before the waist is wrung out.
    const wrung = this.x[CHEST]! - this.turnedFeet();
    const over = Math.sign(wrung) * Math.max(0, Math.abs(wrung) - PIVOTS_PAST);
    const by = Math.max(-PIVOTS_AT * dt, Math.min(PIVOTS_AT * dt, over));
    this.pivot(0, by);
    this.pivot(1, by);
    // The heel of the one behind comes round as the chest does, back to where it belongs.
    const back = 1 - this.front;
    if (over === 0 && stepping[back]! < 0) {
      const off = this.toe(back) - yaw[back]!;
      const out = Math.atan2(Math.sin(off), Math.cos(off));
      const most = COMES_ROUND_AT * dt;
      if (out * wrung < 0 || Math.abs(wrung) < 0.4)
        this.pivot(back as 0 | 1, Math.max(-most, Math.min(most, out)));
    }
    const going = this.since < 0;
    const stride = this.isBare ? FIST_STRIDE : STRIDE;
    if (!going) this.strode = false;
    if (going) this.front = this.steps;
    else if (this.since > this.through + GATHERED) this.front = this.isBare ? 0 : 1;
    for (let k = 0; k < 2; k++) {
      // The one that comes through goes first.
      const i = (k === 0 ? this.front : 1 - this.front) as 0 | 1;
      if (stepping[i]! >= 0) {
        // (Caught on its way home it goes out to them from there: that is its step into this blow.)
        if (going && k === 0 && !this.isBare) this.strode = true;
        continue;
      }
      // Neither leaves the ground while the blow goes home.
      if (this.since >= 0 && this.since < 0.3 * this.through) continue;
      // (One that comes down in this very picture stands.)
      const other = stepping[1 - i]! <= dt ? -1 : stepping[1 - i]!;
      const lags = -this.aheadOf(feet[i]!);
      // One foot stands through every blow.
      if (
        other >= 0 &&
        (going || pace < STANDS_AT || lags <= TRAILS || other >= 0.5 * takes[1 - i]!)
      )
        continue;
      this.spot(i, going ? pace * left : 0, v);
      if (going) this.neverBack(feet[i]!, v);
      const off = Math.hypot(v.x - feet[i]!.x, v.z - feet[i]!.z);
      // (Both stand through a blow.)
      const through = this.since < this.through + this.standsFor();
      const leaves = lags - this.x[AHEAD]! + this.to[AHEAD]!;
      const comesUp = going && this.isBare && !this.strode && leaves > COMES_UP;
      const far = this.isBare ? OFF : STICK_OFF;
      const own = comesUp ? OFF / 2 : going && this.isBare ? FIST_STAYS : far;
      const home = this.isBare && !going && this.since > this.through + GOES_HOME;
      const stays = this.isBare ? STAYS_WIDE : STAYS_IN;
      const least =
        going && k === 1 && !comesUp ? IN_THE_WAY : !going && through && !home ? stays : own;
      // (Home it goes after the front one, which is the further out.)
      if (home && k === 1 && this.away(this.front, 0) > own) continue;
      // (One that stamps does so on the spot as well.)
      const stamps = going && k === 0 && !this.strode && this.row?.plan.lifts !== undefined;
      if (!stamps && off < least && Math.abs(this.toe(i) - yaw[i]!) < 0.9) continue;
      // The back foot stands until the blow is through, unless the body has left it behind, or it is
      // in front of a body that draws back.
      // (Not a fist's: it steps in past it.)
      const inFront = !this.isBare && -lags - (this.to[AHEAD]! - this.x[AHEAD]!) > IN_FRONT;
      if (going && k === 1 && !inFront && !comesUp && lags < TRAILS) continue;
      if (going && k === 1 && left < (inFront ? QUICK : GATHERS)) continue;
      if (going && k === 0) {
        // The one that carries the weight gets out of its way first, if there is time.
        if (yet || left > stride + DOWN_BY) continue;
        // Once it stands, it stands: no second step just before the contact.
        if (this.strode && left < QUICK + DOWN_BY) continue;
        this.strode = true;
      }
      takes[i] = !going
        ? STEP
        : k === 0
          ? Math.max(QUICK, Math.min(stride, left - DOWN_BY))
          : Math.max(QUICK, Math.min(STEP, left - GATHERS));
      stepping[i] = takes[i]!;
      goes[i]!.set(0, 0, 0);
      turns[i] = 0;
    }
    for (const i of [0, 1] as const) {
      const foot = feet[i]!;
      if (stepping[i]! < 0) {
        // (One that had to break its step off comes down where it was.)
        foot.y = Math.max(here.y, foot.y - LIFTS_AT * dt);
        continue;
      }
      if (dt <= 0) continue;
      const speed = goes[i]!;
      this.spot(i, pace * Math.max(0, Math.min(left, stepping[i]!)), v);
      if (going) {
        this.neverBack(foot, v);
        // (Nor on the way home, where this blow caught it.)
        if (this.isBare) speed.addScaledVector(way, Math.max(0, -speed.dot(way)));
      }
      // (Over its place already it comes down there, wherever the body goes now.)
      if (stepping[i]! <= 0.15 * takes[i]!) v.set(foot.x, v.y, foot.z);
      // Told to go elsewhere in the middle of a step, it goes on from where it is at the speed it has.
      let far = Math.hypot(v.x - foot.x, v.z - foot.z);
      // One that stamps is drawn in under the body first, and goes out from there.
      const gathers = this.row?.plan.gathers ?? 0;
      const drawsIn = going && i === this.front && stepping[i]! > 0.5 * takes[i]! ? gathers : 0;
      if (drawsIn > 0) {
        way.copy(AHEADWARD).applyQuaternion(q.setFromAxisAngle(UP, this.heads));
        way.applyQuaternion(rootTurn);
        v.addScaledVector(way, -drawsIn * w.copy(v).sub(here).dot(way));
        far = Math.hypot(v.x - foot.x, v.z - foot.z);
      }
      // (Into a blow it comes down in time, if a little short of there: it is flat before the contact.)
      const most = STRIDES_AT * stepping[i]!;
      if (going && far > most)
        v.sub(foot)
          .multiplyScalar(most / far)
          .add(foot);
      const t = going ? stepping[i]! : Math.max(stepping[i]!, far / STEPS_AT);
      takes[i] = Math.max(takes[i]!, t);
      // It is where it is to stand a little before its sole is.
      const over = Math.max(dt, t - (drawsIn > 0 ? 0.4 : 0.15) * takes[i]!);
      const u = Math.min(1, dt / over);
      const turn = this.toe(i) - yaw[i]!;
      const x = foot.x;
      const z = foot.z;
      foot.x = onward(x, speed.x, v.x, over, u);
      foot.z = onward(z, speed.z, v.z, over, u);
      speed.x = onwardSpeed(x, speed.x, v.x, over, u);
      speed.z = onwardSpeed(z, speed.z, v.z, over, u);
      // (Not against a chest that is as far round as the feet let it be.)
      const goesOn = Math.sin(turn) * wrung < 0 && Math.abs(wrung) > PIVOTS_PAST * 0.8;
      const by = goesOn ? 0 : Math.atan2(Math.sin(turn), Math.cos(turn));
      yaw[i]! += onward(0, turns[i]!, by, over, u);
      turns[i] = onwardSpeed(0, turns[i]!, by, over, u);
      stepping[i] = t - dt;
      const low =
        going || this.since < 0
          ? this.isBare
            ? FIST_LIFT
            : LIFT
          : i === this.front
            ? HOME_LIFT
            : REAR_LIFT;
      const lifts = going && i === this.front ? (this.row?.plan.lifts ?? low) : low;
      let high = lifts * Math.sqrt(Math.sin((Math.PI * Math.max(0, stepping[i]!)) / takes[i]!));
      // (It is over the ground for as long as it is not there.)
      high = Math.max(high, lifts * Math.min(1, far / STILL_FAR));
      const was = foot.y - here.y;
      foot.y = here.y + Math.max(was - LIFTS_AT * dt, Math.min(was + LIFTS_AT * dt, high));
      if (stepping[i]! <= 1e-4) {
        stepping[i] = -1;
        foot.y = here.y;
      }
    }
    // A long lunge drags the one behind after it, on its toe.
    const rear = feet[1 - this.front]!;
    const front = feet[this.front]!;
    if (going && left > dt && this.isBare && stepping[1 - this.front]! < 0) {
      // Where the hips land it is out of reach of its leg: it comes along on the way there, and not all
      // of it in the picture of the contact, when the leg had nothing left.
      way.copy(AHEADWARD).applyQuaternion(q.setFromAxisAngle(UP, this.heads));
      way.applyQuaternion(rootTurn);
      const hip = this.lands[AHEAD]! + pace * left;
      const x = here.x + way.x * hip - rear.x;
      const z = here.z + way.z * hip - rear.z;
      const far = Math.hypot(x, z);
      const comes = far > TRAILS_BY ? ((far - TRAILS_BY) / far) * Math.min(1, dt / left) : 0;
      rear.x += x * comes;
      rear.z += z * comes;
    }
    const apart = Math.hypot(rear.x - front.x, rear.z - front.z);
    if (apart <= SPLITS || stepping[1 - this.front]! >= 0) return;
    const drag = Math.min(apart - SPLITS, DRAGS_AT * dt) / apart;
    rear.x += (front.x - rear.x) * drag;
    rear.z += (front.z - rear.z) * drag;
  }

  /**
   * Into a blow no foot goes back: `to` is no less far ahead than `foot` is. (With a stick by no more than
   * COMES_IN, and in the air: a backhand takes the hip of that leg back, and a foot left out where the
   * forehand had it was past its length, dragged in over the ground as the blow landed.)
   */
  private neverBack(foot: Vector3, to: Vector3): void {
    way.copy(AHEADWARD).applyQuaternion(q.setFromAxisAngle(UP, this.heads));
    way.applyQuaternion(rootTurn);
    const most = this.isBare || this.row?.plan.gathers === 0 ? 0 : COMES_IN;
    to.addScaledVector(way, Math.max(0, w.copy(foot).sub(to).dot(way) - most));
  }

  /** Where foot `i` is to stand, the body having gone on by `further` (m), in the world. */
  private spot(i: 0 | 1, further: number, out: Vector3): void {
    // (The hips go into a blow after it: the foot that comes through lands further out.)
    // (Carried far by the sim it stretches less: the one behind is left back by so much more.)
    // (Nor is it a long stride to one so near that the hips stay back.)
    const plans = this.row?.lands[AHEAD] ?? 0;
    const goesIn = plans > 0 ? Math.sqrt(Math.max(0, Math.min(1, this.to[AHEAD]! / plans))) : 1;
    const strides =
      this.since < 0
        ? (this.row?.plan.strides ?? STRIDES) * goesIn -
          Math.min(CARRIED, this.carried * (this.row?.plan.shortens ?? 0))
        : 0;
    const guards = this.isBare && this.since >= 0 && !this.aside;
    const sticks = !this.isBare && this.since >= 0;
    const front = guards ? GUARD_FRONT : sticks ? STICK_FRONT : FRONT + strides;
    const back = guards ? GUARD_BACK : sticks ? STICK_BACK : BACK;
    const wide = guards ? GUARD_WIDE : this.isBare && this.since < 0 ? FIST_WIDE : WIDE;
    let ahead = (i === this.front ? front : back) + this.to[AHEAD]! * 0.8;
    if (this.isBare && this.since < 0 && i === this.front)
      ahead = Math.min(ahead, Math.max(FRONT, this.to[AHEAD]! + UNDER_THEM));
    else if (this.isBare && this.since < 0) ahead = Math.max(ahead, this.to[AHEAD]! - STAYS_NEAR);
    // (Aimed round to that side the hips take the leg back with them: landed past its length, the foot
    // was dragged after it over the ground.)
    if (!this.isBare && this.since < 0 && i === this.front) {
      const round = (this.led[CHEST]! - this.heads) * (i === 0 ? 1 : -1);
      ahead -= TURNS_BACK * Math.sin(Math.max(0, Math.min(1.2, round)));
    }
    ahead += further;
    out.set(i === 0 ? -wide : wide, 0, -ahead).applyQuaternion(q.setFromAxisAngle(UP, this.heads));
    out.applyQuaternion(rootTurn).add(here);
  }

  /** Where the front foot stands, or stood before this step: so far ahead of the body (m). */
  private frontAt = -1;
  /** Since it took the body over from the walk (s). */
  private had = 0;
  /** From the hips to the ankle, standing upright (m). */
  private stoodUp = 1;
  /** How far round each boot points that stands straight ahead (rad). */
  private readonly splay = [0, 0];
  /** The hips `ahead` of the body (m), or as near to the front foot as its leg is long. */
  private overFeet(ahead: number, dt: number): number {
    if (!this.isBare || !this.stood || this.backs) return ahead;
    this.straightens(dt);
    // (While it is in the air, from where it stood.)
    if (this.stepping[this.front]! < 0 || this.since >= 0) {
      const at = this.aheadOf(this.feet[this.front]!) + this.x[AHEAD]!;
      this.frontAt = Math.max(at, this.frontAt - LETS_HOME * dt);
    }
    const off = ahead - this.frontAt + this.behindFront(this.x[DOWN]!);
    const by = (Math.sqrt(off * off + 4 * HOLDS_SOFTLY ** 2) - off) / 2;
    const hips = ahead + by * this.legs;
    // (Out of a walk its legs were nearly straight: they bend for where the feet stand, they do not drop.)
    this.had += dt;
    const bent = Math.min(1, this.had / KNEES_BEND_IN);
    this.x[DOWN]! += this.legs * this.kneesGive(hips, this.x[DOWN]!) * bent * bent * (3 - 2 * bent);
    return hips;
  }

  /** The leg under them is so much of its length: in the stance seen from aside the feet are too far apart for more. */
  private knees = KNEES_GIVE;
  private straightens(dt: number): void {
    const steps = this.stepping[0]! >= 0 || this.stepping[1]! >= 0;
    const soft = steps ? KNEES_STEP : KNEES_SOFT;
    const to = this.since > RISES_AFTER && !this.aside ? soft : KNEES_GIVE;
    this.knees += (to - this.knees) * (1 - Math.exp(-dt * RISES_AT));
  }

  /** How far behind the front foot its leg lets the hips be, so far `down` (m). */
  private behindFront(down: number): number {
    const leg = this.stoodUp * Math.max(FRONT_LEG, this.knees + LONGER);
    const high = this.hipsAt.y - down - this.ankle[this.front]!;
    const least = Math.min(high, this.stoodUp * this.knees);
    return Math.sqrt(leg * leg - least * least);
  }

  /** How much further down they must be for both feet to stand where they do (m): no leg is longer. */
  private kneesGive(hips: number, down: number): number {
    const leg = this.stoodUp * Math.max(FRONT_LEG, this.knees + LONGER);
    const high = this.hipsAt.y - down - this.ankle[this.front]!;
    const flat = Math.min(0.5, Math.max(0, this.frontAt - hips));
    // (The one behind is up on its ball as they go on over the front one.)
    const back = (1 - this.front) as 0 | 1;
    const behind = hips - this.aheadOf(this.feet[back]) - this.x[AHEAD]! - ON_ITS_BALL;
    // (`v`, `way`: from the body to that foot, and which way is ahead.)
    const beside = Math.abs(v.x * way.z - v.z * way.x + this.x[ASIDE]!) - HIP_WIDE;
    const left =
      this.stepping[back]! >= 0
        ? 0
        : Math.min(0.5, Math.sqrt(Math.max(0, behind) ** 2 + Math.max(0, beside) ** 2));
    const over = Math.max(
      high - Math.sqrt(leg * leg - flat * flat),
      high - ON_ITS_BALL - Math.sqrt(leg * leg - left * left),
    );
    return (Math.sqrt(over * over + 1e-4) + over) / 2;
  }

  /** How far foot `i` is from there (m). */
  private away(i: 0 | 1, further: number): number {
    this.spot(i, further, w);
    return Math.hypot(w.x - this.feet[i].x, w.z - this.feet[i].z);
  }

  private aheadOf(foot: Vector3): number {
    way.copy(AHEADWARD).applyQuaternion(rootTurn);
    return v.copy(foot).sub(here).dot(way) - this.x[AHEAD]!;
  }

  /** Which way foot `i` points as it is drawn, in the world (rad). */
  private drawnToe(i: number): number {
    this.rig.legs[i]![2].getWorldQuaternion(q).multiply(this.flat(i).invert());
    way.copy(AHEADWARD).applyQuaternion(q);
    return Math.atan2(-way.x, -way.z);
  }

  /** Which way foot `i` is to point, in the world (rad). */
  private toe(i: number): number {
    way.copy(AHEADWARD).applyQuaternion(rootTurn);
    const face = Math.atan2(-way.x, -way.z);
    const out = i === this.front ? FRONT_TOE : BACK_TOE;
    // (What the body turns itself, they have gone already.)
    const more = this.faces - this.heads;
    return (
      face +
      this.heads +
      Math.max(-LEANS_ROUND, Math.min(LEANS_ROUND, more)) * STEPS_ROUND +
      (i === 0 ? out : -out)
    );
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
    const ready = this.since - this.through - COMES_BACK * (this.isBare ? 0.3 : 0.6);
    const want = this.since >= 0 && ready > 0 ? 1 : 0;
    this.yields[0] = Math.max(0, this.yields[0]! - UP_AGAIN * dt);
    this.alive += Math.max(-6 * dt, Math.min(2.5 * dt, want - this.alive));
    this.beat = (this.beat + dt) % (2 * SHIFTS);
    const { x, shown, alive } = this;
    shown.set(x);
    if (this.stays !== 0) {
      shown[HIPS]! += this.stays * 0.2;
      shown[CHEST]! += this.stays * 0.6;
      shown[ARM]! += this.stays * 0.4;
      shown[STICK]! += this.stays * 0.4;
    }
    if (this.tucked > 0) {
      const k = this.tucked * this.tucked * (3 - 2 * this.tucked);
      shown[ARM]! += (TUCKS.arm * this.row!.plan.comes - shown[ARM]!) * k;
      shown[ARM_UP]! += (TUCKS.armUp - shown[ARM_UP]!) * k;
      shown[ARM_OUT]! += (TUCKS.armOut - shown[ARM_OUT]!) * k;
      shown[STICK]! += (TUCKS.stick * this.row!.plan.comes - shown[STICK]!) * k;
      shown[STICK_UP]! += (TUCKS.stickUp - shown[STICK_UP]!) * k;
    }
    if (this.pressed > 0) for (let i = 0; i < N; i++) shown[i]! += this.given[i]! * this.pressed;
    if (alive <= 0) return;
    const w = alive * alive * (3 - 2 * alive);
    const side = Math.sin((this.beat * Math.PI) / SHIFTS);
    const bob = Math.sin((this.beat * 2 * Math.PI) / SHIFTS + 0.6);
    shown[ASIDE]! += 0.05 * side * w;
    shown[AHEAD]! += 0.03 * bob * w;
    shown[DOWN]! += 0.018 * (1 + bob) * w;
    shown[HIPS]! += 6 * D * side * w;
    shown[CHEST]! -= 6 * D * side * w;
    shown[LEAN]! += 2.5 * D * bob * w;
    shown[ARM_UP]! += 3 * D * bob * w;
    shown[STICK]! += 8 * D * side * w;
    shown[STICK_UP]! -= 8 * D * bob * w;
    shown[LEFT_UP]! += 3 * D * side * w;
  }
  private readonly shown = new Float64Array(N);
  private alive = 0;
  private beat = 0;

  /**
   * The skeleton from the numbers: hips, legs, spine, head, arms, stick. Only what carries the stick
   * (`all` false) while it still looks for where that lies: nothing else is asked of that one.
   */
  private write(all = true): void {
    const { bones, shown: x, rig, legs } = this;
    const spine = bones.spine;
    this.trunkTurns(x);
    // The hips, and the feet under them.
    if (legs > 1e-3) {
      // (`getWorldPosition` brings a bone and those above it up to date.)
      for (let i = 0; i < 2; i++) rig.legs[i]![2].getWorldPosition(rig.goal(i));
      if (all) {
        const [l, r] = this.feet;
        const own = this.rises(here.x, here.z);
        const lower = Math.min(own, this.rises(l.x, l.z), this.rises(r.x, r.z));
        this.settles = own + SETTLES * (lower - own);
      }
      v.set(x[ASIDE]!, this.settles - x[DOWN]!, -x[AHEAD]!).add(this.hipsAt);
      v.applyQuaternion(rootTurn).add(here).sub(rig.hips.getWorldPosition(w));
      rig.moveHips(v.multiplyScalar(legs), 0);
      p.copy(rootTurn).multiply(hipsTurn).multiply(this.stands[0]!);
      setWorldRotation(bones.hips, p, legs);
      // (Whatever hangs from the hips and the spine is brought along once, by the last of them.)
      bones.hips.updateWorldMatrix(false, false);
      // (With a stick before the arm looks for where it lies too: it hangs from those hips.)
      if (all || !this.isBare) {
        for (const [thigh] of rig.legs) thigh.updateMatrixWorld(true);
        this.givesWay();
      }
      if (all) for (let i = 0; i < 2; i++) this.stand(i, legs);
    }
    // The spine turns by thirds from the hips to the chest, whoever has the hips.
    bones.hips.getWorldQuaternion(hipsTurn).multiply(q.copy(this.stands[0]!).invert());
    hipsTurn.premultiply(q.copy(rootTurn).invert());
    for (let i = 0; i < spine.length; i++) {
      turned.copy(hipsTurn).slerp(chestTurn, (i + 1) / spine.length);
      p.copy(rootTurn)
        .multiply(turned)
        .multiply(this.stands[i + 1]!);
      spine[i]!.updateWorldMatrix(true, false);
      setWorldRotation(spine[i]!, p);
      if (i === spine.length - 1) spine[i]!.updateMatrixWorld(true);
    }
    // The eyes stay on whom it strikes.
    for (let k = 0; all && k < 2; k++) {
      const b = k === 0 ? bones.neck : bones.head;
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
    if (all) this.bend(bones.left, 3, x[LEFT]!, x[LEFT_UP]!, x[LEFT_OUT]!, -1, x[LEFT_ELBOW]!);
    this.bend(bones.right, 0, x[ARM]!, x[ARM_UP]!, x[ARM_OUT]!, 1, x[ELBOW]!);
    const fist = bones.right[2];
    points(x[STICK]!, x[STICK_UP]!, chestTurn, way);
    // (A fist goes on straight from the forearm.)
    if (this.isBare) fist.getWorldPosition(way).sub(bones.right[1].getWorldPosition(v)).normalize();
    v.copy(this.axis).transformDirection(fist.matrixWorld);
    q.setFromUnitVectors(v, way);
    fist.getWorldQuaternion(p).premultiply(q);
    this.rolls(p);
    setWorldRotation(fist, p);
    fist.getWorldPosition(this.held).sub(here).applyQuaternion(q.copy(rootTurn).invert());
    if (this.isBare) this.fingers.close(this.clenched);
    fist.updateMatrixWorld(true);
  }

  /**
   * After a hit it took has bent the body: the blow goes on, hand and stick where they were on their
   * way. On guard they give with the rest.
   */
  steady(dt: number, bent: boolean): void {
    const strikes = this.row !== null && this.since < this.through;
    this.sure += Math.max(-dt / LETS_GIVE, Math.min(dt / STEADIES, (strikes ? 1 : 0) - this.sure));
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
    v.copy(this.axis).applyQuaternion(q);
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

  /** Which way an elbow hangs by itself, its hand `up` above the shoulder (rad): to `pole`. */
  private hangs(up: number, side: number): Vector3 {
    const raised = Math.max(0, Math.sin(up));
    pole.set(side * (0.6 + 0.4 * raised), -0.8 + 0.9 * raised, 0.25 - 0.6 * raised);
    return pole.applyQuaternion(chestTurn);
  }

  /** An arm to where its numbers have the hand; the elbow hangs down and out, and up with it. */
  private bend(
    arm: Arm,
    own: number,
    round: number,
    up: number,
    out: number,
    side: number,
    swings: number,
  ): void {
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
    end.copy(hand).sub(shoulder).normalize();
    this.hangs(up, side).projectOnPlane(end).applyAxisAngle(end, swings);
    solveTwoBone(shoulder, l1, l2, hand, pole, palm, end);
    aimBone(arm[0], shoulder, elbow, palm);
    arm[1].getWorldPosition(elbow);
    arm[2].getWorldPosition(wrist);
    aimBone(arm[1], elbow, wrist, end);
  }

  /** How far they are down for a foot as the next blow is drawn back (m). */
  private readonly yields = new Float64Array(1);

  /** The next blow with a stick is being drawn back, and has not got the hips yet. */
  private get winds(): boolean {
    return this.since < 0 && !this.isBare && this.left > DRAWN_BACK_TO;
  }

  /**
   * Drawn back for the next blow with a stick the foot out in front stays where it stands: it comes up on
   * its ball, and what its leg is short of after that the hips go down. Next to flat as that leg is, three
   * centimetres short it came in over the ground by 20 in one picture, and looked like a hop.
   */
  private drawsBack(): void {
    if (!this.winds) return;
    for (let i = 0; i < 2; i++) {
      if (this.stepping[i]! >= 0) continue;
      v.copy(this.feet[i]!);
      v.y += this.ankle[i]! + this.rises(v.x, v.z);
      const short = this.rig.beyond(this.rig.legs[i]!, v) - UP_ON_IT;
      this.yields[0] = Math.max(this.yields[0]!, Math.min(SINKS_FOR, short));
    }
  }

  /**
   * On guard it is the hips that give way to a foot, and not the foot to them: standing as tall as
   * a leg is long, one stepped on the spot with every sway. As the stick goes home it is so at once for
   * the foot he stands on: coming up over it, the hips dragged it 5 cm a picture along the ground.
   */
  private givesWay(): void {
    const { rig, bones, since } = this;
    const guard = since - GIVES_AFTER[this.isBare ? 'fists' : 'stick'];
    let short = 0;
    this.drawsBack();
    for (let i = 0; i < 2; i++) {
      // (From when it stands there, and not only from the contact: then the hips came up over it as the
      // stick came down, and the boot slid back 5 cm in the one picture that shows the blow.)
      const gives = this.isBare || i !== this.front ? guard : Math.max(guard, this.standsSince);
      if (gives <= 0) continue;
      v.copy(this.feet[i]!);
      v.y += this.ankle[i]! + this.rises(v.x, v.z);
      short = Math.max(short, Math.min(rig.beyond(rig.legs[i]!, v), gives * GIVES_AT));
    }
    short = Math.max(Math.min(short, GIVES_WAY), this.yields[0]!);
    if (short <= 0) return;
    rig.moveHips(v.set(0, -short * this.legs, 0), 0);
    bones.hips.updateWorldMatrix(false, false);
    for (const [thigh] of rig.legs) thigh.updateMatrixWorld(true);
  }

  /**
   * How much higher the drawn ground is there than where the sim has the body (m): a couple of
   * centimetres lower under it, and down a slope more. The feet stood at the body's own height, and
   * hung over the ground for the whole of a blow. With the stick too, 3 cm in new boots: lit ground
   * under the front one, and it read as raised.
   */
  private rises(x: number, z: number): number {
    if (!this.groundAt) return 0;
    const by = this.groundAt(x, z) - here.y;
    // (NaN: no ground there yet.)
    return by === by ? Math.max(-STEEPEST, Math.min(STEEPEST, by)) : 0;
  }

  /** Leg `i` to where its foot stands; the heel comes up as the body leaves it behind. */
  private stand(i: number, share: number): void {
    const { rig } = this;
    const leg = rig.legs[i]!;
    const goal = rig.goal(i);
    // The sole's own turn, over the ground.
    const facing = this.yaw[i]!;
    this.sole(i, v);
    rig.hips.getWorldPosition(w);
    const points = this.isBare ? facing + this.splay[i]! : facing;
    way.set(-Math.sin(points), 0, -Math.cos(points));
    const behind = w.sub(v).dot(way);
    const drives = i === this.front ? 0 : this.shown[HEEL]!;
    const most = this.isBare ? HEEL_UP : 0.9;
    let heel = Math.min(most, Math.max(drives, (behind - 0.16) * 2.2));
    if (heel > 0) this.onItsBall(i, heel, drives, points);
    // The leg at its full length behind: the heel comes up further before the foot is dragged.
    // (Until it steps: let go with the end of the blow it was dragged 7 cm in that picture.)
    const inBlow = i !== this.front && this.since < this.through + this.standsFor();
    if (!this.isBare && (inBlow || (this.winds && this.stepping[i]! < 0)) && share > 0.98)
      for (let more = 0; more < 4 && heel < most; more++) {
        const short = rig.beyond(leg, v);
        if (short <= 0) break;
        heel = Math.min(most, Math.max(0, heel) + short * ON_TOES);
        this.sole(i, v);
        this.onItsBall(i, heel, drives, points);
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
    const out = KNEES_OUT[this.isBare ? 'fists' : 'stick'][i === this.front ? 0 : 1]!;
    rig.reach(leg, goal, (i === 0 ? out : -out) * share);
    setWorldRotation(leg[2], q, share);
    leg[2].updateMatrixWorld(true);
  }

  /** The ankle over the whole sole on the ground, into `at`, and the foot's turn into `q`. */
  private sole(i: number, at: Vector3): void {
    at.copy(this.feet[i]!);
    at.y += this.ankle[i]! + this.rises(at.x, at.z);
    q.setFromAxisAngle(UP, this.yaw[i]!).multiply(this.flat(i));
  }

  /** `v` and `q` of a whole sole turned round the ball of the foot, which stays where it is. */
  private onItsBall(i: number, heel: number, drives: number, points: number): void {
    way.set(-Math.sin(points), 0, -Math.cos(points));
    end
      .copy(way)
      .multiplyScalar(BALL)
      .setY(-this.ankle[i]! * 0.8);
    pole.crossVectors(way, UP);
    turned.setFromAxisAngle(pole, -heel);
    // (Driven from there, the heel turns out as it comes up.)
    const outward = this.isBare ? Math.min(drives, heel) : drives;
    if (drives > 0) turned.premultiply(p.setFromAxisAngle(UP, i === 0 ? -outward : outward));
    v.add(end).sub(end.applyQuaternion(turned));
    q.premultiply(turned);
    // (A boot is longer than its ball is far: its tip went 2 cm into the ground.)
    let low = 0;
    for (const p of this.under[i]!) low = Math.min(low, end.copy(p).applyQuaternion(q).y);
    const stands = this.feet[i]!;
    v.y = Math.max(v.y, stands.y + this.rises(stands.x, stands.z) - low);
  }

  /** The sole flat, pointing straight ahead: the idle's, without the way it was turned. */
  private flat(i: number): Quaternion {
    const s = this.soles[i]!;
    return turned.copy(s);
  }
}
