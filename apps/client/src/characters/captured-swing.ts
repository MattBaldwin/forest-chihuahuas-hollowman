/**
 * Swings from recorded full-body motion (#310), fitted to a body and to the game. A recording
 * gives how a body moves: every bone's turn in space, and where the hips and feet go. The rest is
 * ours: when each part plays (`times`, in the sim's phases), where the feet stand (`ground`: the
 * recording travels metres, the sim's body stays where the sim has it), and the moment of contact,
 * found by swinging the weapon at a target until it touches.
 *
 * Bones are matched by the direction they point in, not by their own axes, so our skeleton is
 * unchanged and its proportions stay its own.
 */
import {
  type AnimationClip,
  type Bone,
  MathUtils,
  type Object3D,
  Quaternion,
  Vector3,
} from 'three';
import { PLANS } from './blow-plan';
import motion from './captured-motion.json';
import { touchDistance, type BendPoints, type WeaponPose } from './contact';
import { bone, GaitBuilder, poseAtStart, QUATERNIUS_GAIT_BONES, setWorldQuaternion } from './gait';
import { gripFrame } from './grip';
import { findSoles } from './ground-contact';
import { aimBone, solveTwoBone } from './ik';
import {
  FOLLOWED,
  phaseSeconds,
  secondsPhase,
  smoothKeys,
  type SwingClip,
  type SwingSpec,
} from './swing';

type ClipName = keyof typeof motion.clips;

interface GroundKey {
  t: number;
  /** Feet ahead of the stance's own place (m), and how far each is lifted beyond the recording. */
  l?: number;
  r?: number;
  /** How much of the recorded stance's length is kept (0..1), and of its depth. */
  stance?: number;
  deep?: number;
  /** The feet brought in from where the recording has them sideways (1: as wide as at rest). */
  narrow?: number;
  hip?: number;
  /** The back straightened against the recording (degrees). */
  straight?: number;
  /**
   * How flat the right sole is put down, against the recording (0..1), and how far the left heel is
   * up (degrees): where we lead with the other foot than the recording does.
   */
  rFlat?: number;
  lHeel?: number;
  /** Turned this far to the weapon's side from the waist up, the hips half (degrees). */
  coil?: number;
  /**
   * Where the stance stands: 0 where the swing before left it, 1 where this one's weapon meets
   * the target. Each foot goes while it is off the ground, the hips when they like.
   */
  lGo?: number;
  rGo?: number;
  hipGo?: number;
  /** 1: in the stance; 0: back where the sim has the body. */
  away?: number;
}

export interface CapturedSpec {
  seconds: SwingSpec['seconds'];
  early?: SwingSpec['early'];
  /** Phase → recorded frame. `contact` is phase 1. */
  times: readonly (readonly [phase: number, clip: ClipName, frame: number])[];
  contact: readonly [clip: ClipName, frame: number];
  /**
   * A swing that follows another in a chain goes on from that one's contact: `times` begins there,
   * or this does, turning into `times` over `into` (phases). It is taken up at whatever moment of
   * the recording the one before has got to.
   */
  carry?: {
    times: readonly (readonly [phase: number, clip: ClipName, frame: number])[];
    into: readonly [from: number, to: number];
  };
  /** How far away the close version's target stands, and the lunge's (m). */
  at: readonly [near: number, far: number];
  ground: readonly GroundKey[];
  /**
   * Where the fist is moved to at contact against the recording (m: left, up, ahead), up close
   * and in the lunge: a bent arm for a target close by. It comes and goes round the contact.
   */
  fist: readonly [near: Offset, far: Offset];
  /** When each foot is off the ground (phases). Between its steps a sole does not move at all. */
  steps: { readonly l: readonly Step[]; readonly r: readonly Step[] };
  /** Its own steps carry the body in (`SwingClip.lunge`). */
  lunge?: boolean;
  /** Up close: how much of its reach the arm keeps at contact. Only the elbow bends for it. */
  bend: number;
  /** Where the weapon is led on its way, instead of where the recording has it. */
  arc?: readonly ArcKey[];
  /** It has left the pose it sets off from after no less than the wind-up from here (phase). */
  leaves: number;
  /** How much straighter the back is up close (degrees). */
  upright: number;
}

/**
 * A place on the weapon's way: the fist from the shoulder (m: right, up, ahead) and where the weapon
 * points (right, up, ahead; any length). Without them: where the recording has it, which the way's
 * two ends are.
 */
interface ArcKey {
  t: number;
  fist?: Offset;
  points?: Offset;
}

type Step = readonly [up: number, down: number];
type Offset = readonly [left: number, up: number, ahead: number];

/** How much of the contact's correction shows at a phase. */
function contactShare(phase: number): number {
  const u = phase < 1 ? (phase - 0.2) / 0.8 : (2.1 - phase) / 1.1;
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
}

const COMBO = 'Sword_Regular_Combo';
const HOME = { l: 0, r: 0.055 };

/** Feet and hips home again, one short step each (`steps`). */
const back = (l: number, r: number): GroundKey[] => [
  { t: 2.9, l, r, away: 1, hip: 0, deep: 0.12 },
  { t: 3.5, ...HOME, away: 0 },
  { t: 3.95, straight: 0, deep: 0, hip: 0 },
];

/** A way to point: `round` degrees from ahead to the right, `up` degrees above level. */
const aim = (round: number, up: number): Offset => {
  const [a, b] = [(round * Math.PI) / 180, (up * Math.PI) / 180];
  return [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
};
/**
 * The stick from the backhand's contact into the blow from above. It goes the way the recordings
 * do, round behind the shoulder and over the top; but they get there in two frames and then hang,
 * pointing back at the camera. Here it leaves as fast and slows all the way round, and leans out to
 * the right, so that it shows. By the overhead's phases, and by the backhand's (`after`), whose
 * follow-through is the start of it.
 */
const LOOP: readonly (ArcKey & { after?: number })[] = [
  { t: 0, after: 1 },
  { t: 0.12, after: 1.18, fist: [0.2, 0.22, 0.46], points: aim(-6, 14) },
  { t: 0.21, after: 1.5, fist: [0.46, 0.17, 0.22], points: aim(42, 14) },
  { t: 0.25, after: 1.66, fist: [0.53, 0.17, 0.02], points: aim(74, 18) },
  { t: 0.3, after: 1.92, fist: [0.5, 0.2, -0.13], points: aim(95, 27) },
  { t: 0.34, after: 2.15, fist: [0.46, 0.23, -0.21], points: aim(109, 35) },
  { t: 0.38, after: 2.4, fist: [0.42, 0.28, -0.25], points: aim(119, 42) },
  { t: 0.44, fist: [0.39, 0.33, -0.25], points: aim(126, 47) },
  { t: 0.58, fist: [0.37, 0.41, -0.15], points: aim(128, 52) },
  { t: 0.68, fist: [0.36, 0.45, -0.02], points: aim(121, 56) },
  // Over the top, and down on them.
  { t: 0.8, fist: [0.26, 0.48, 0.2], points: aim(90, 56) },
  { t: 0.92, fist: [-0.12, 0.33, 0.49], points: aim(27, 36) },
  { t: 1 },
];

export const CAPTURED: Readonly<Record<string, CapturedSpec>> = {
  forehand: {
    seconds: [0.15, 0.1, 0.3],
    early: 0.1,
    times: [
      // The coil keeps winding while the swing waits for the sim; only then does it strike.
      [0, COMBO, 1],
      [0.45, COMBO, 5],
      [1.5, COMBO, 8.4],
      [2, COMBO, 10],
      [2.33, COMBO, 13],
      [3, 'Sword_Regular_A_Rec', 14],
      [4, 'Sword_Regular_A_Rec', 27],
    ],
    contact: [COMBO, 7.2],
    fist: [
      [0, 0, 0],
      [0.12, 0.2, 0],
    ],
    bend: 0.4,
    leaves: 0.7,
    upright: 12,
    at: [0.7, 1.95],
    steps: {
      l: [
        [0, 0.7],
        [2.2, 2.95],
        [3.5, 3.95],
      ],
      r: [
        [0.5, 0.99],
        [3, 3.5],
      ],
    },
    ground: [
      { t: 0, ...HOME, stance: 0.6, deep: 0.5, lGo: 0, rGo: 0, hipGo: 0, away: 1, straight: 0 },
      // One foot, then the other: the back one makes room, the front one steps in with the strike.
      // (The front one takes as long as the blow leaves it: a Hollowed was in its lunge within two
      // pictures and then stood still, and a player reads the blow from exactly that.)
      { t: 0.08, l: HOME.l, lGo: 0 },
      { t: 0.66, l: -0.18, lGo: 1 },
      { t: 0.5, r: HOME.r, rGo: 0 },
      { t: 0.97, r: 0.32, rGo: 1 },
      { t: 0.7, deep: 0.5 },
      { t: 1, hipGo: 1 },
      { t: 2.33, l: -0.18, r: 0.32, deep: 0.5 },
      ...back(-0.1, 0.32),
    ],
  },
  backhand: {
    seconds: [0.15, 0.1, 0.3],
    early: 0.34,
    times: [
      // On from the forehand's contact: its follow-through is this one's drawing back.
      [0, COMBO, 7.2],
      [0.16, COMBO, 8],
      [0.3, COMBO, 9.94],
      [0.45, COMBO, 16.85],
      [0.62, COMBO, 19.29],
      [0.8, COMBO, 20.19],
      [1.5, COMBO, 22.4],
      [2, COMBO, 23.8],
      [2.25, COMBO, 27],
      [2.4, 'Sword_Regular_B_Rec', 8],
      [3, 'Sword_Regular_B_Rec', 18],
      [4, 'Sword_Regular_B_Rec', 30],
    ],
    contact: [COMBO, 21.36],
    arc: [
      ...LOOP.flatMap((k) => (k.after === undefined ? [] : [{ ...k, t: k.after }])),
      { t: 2.9 },
    ],
    fist: [
      [0, 0, 0],
      [0, 0.02, 0],
    ],
    bend: 0.65,
    leaves: 0.2,
    upright: 8,
    at: [0.7, 1.95],
    lunge: true,
    steps: {
      l: [
        // The back foot comes up behind the blow; left where it was, it would pull the hips down.
        [0.38, 0.98],
        [2.45, 3],
        [3.5, 3.95],
      ],
      // The front one steps in first, from where a chain takes this up, and is down before the blow.
      r: [
        [0.26, 0.56],
        [3, 3.5],
      ],
    },
    ground: [
      {
        t: 0,
        l: -0.18,
        r: 0.32,
        stance: 0.6,
        deep: 0.5,
        lGo: 0,
        rGo: 0,
        hipGo: 0,
        hip: 0,
        away: 1,
        straight: 0,
      },
      { t: 0.26, rGo: 0, r: 0.32, narrow: 0 },
      { t: 0.54, rGo: 1, r: 0.24, narrow: 0.6 },
      { t: 0.38, l: -0.18, lGo: 0 },
      { t: 0.96, l: -0.2, lGo: 1 },
      // (The recording leaps: its hips are far ahead of its feet.)
      { t: 0.5, hipGo: 0.6 },
      { t: 1, hipGo: 1, hip: -0.07, straight: 27, deep: 0.3 },
      { t: 2.05, deep: 0.3 },
      { t: 2.33, hip: -0.09, deep: 0.2, straight: 24, l: -0.2, r: 0.24 },
      ...back(-0.1, 0.24),
    ],
  },
  overhead: {
    seconds: [0.25, 0.1, 0.35],
    times: [
      // The recorded leap is cut: the arm goes up out of the backhand's follow-through.
      [0, COMBO, 45.3],
      [0.5, COMBO, 45.7],
      [2, COMBO, 50],
      [2.2, COMBO, 57],
      [2.5, COMBO, 63.5],
      [3, COMBO, 70],
      [4, COMBO, 80],
    ],
    contact: [COMBO, 47.2],
    arc: LOOP,
    lunge: true,
    carry: {
      times: [
        [0, COMBO, 21.36],
        [0.16, COMBO, 22],
        [0.32, COMBO, 22.9],
        [0.45, COMBO, 24.5],
        [0.65, COMBO, 26],
      ],
      into: [0.02, 0.75],
    },
    fist: [
      [0.18, 0.1, 0],
      [0.18, 0.2, 0],
    ],
    bend: 0.65,
    leaves: 0.2,
    upright: 10,
    at: [0.7, 1.95],
    steps: {
      // The front foot reaches out and is down just before the blow, which falls over it. The back
      // one stands until the body has risen, comes up, and only then the front one goes home.
      l: [[2.6, 3.28]],
      r: [
        [0.4, 0.88],
        [3.34, 3.78],
      ],
    },
    ground: [
      {
        t: 0,
        l: -0.2,
        r: 0.24,
        stance: 0.6,
        deep: 0.7,
        lGo: 0,
        rGo: 0,
        hipGo: 0,
        away: 1,
        hip: -0.09,
        narrow: 0.6,
      },
      // Low and coiling on, the way the backhand left it; it rises only as the arm goes over.
      { t: 0, straight: 8, coil: 0 },
      { t: 0.4, straight: 14, hip: -0.06, deep: 0.65, r: 0.24, rGo: 0, lHeel: 0 },
      { t: 0.26, rFlat: 0 },
      { t: 0.5, coil: 16 },
      { t: 0.84, r: 0.5, rGo: 1, straight: 20, deep: 0.55, rFlat: 1, lHeel: 22 },
      { t: 1, l: -0.18, coil: 0, hip: 0.02, hipGo: 1, straight: 22, deep: 0.5 },
      // The chest and hips drop through after it onto the front leg, and come up again at once:
      // held down there until he may act again, he stood frozen while others walked up.
      { t: 1.55, hip: 0.13, straight: 6, deep: 0.36, lHeel: 42 },
      { t: 1.95, hip: 0.13, straight: 8, deep: 0.34 },
      { t: 2.35, straight: 12, deep: 0.3 },
      {
        t: 2.55,
        hip: 0.15,
        straight: 20,
        deep: 0.17,
        l: -0.18,
        lGo: 0,
        r: 0.5,
        away: 1,
        lHeel: 42,
      },
      { t: 2.9, hip: 0.17 },
      { t: 3.4, lHeel: 0 },
      { t: 3.28, l: HOME.l, lGo: 1, hip: 0.12, straight: 20, deep: 0.03, r: 0.5 },
      { t: 3.3, away: 0.6 },
      { t: 3.8, l: HOME.l, r: HOME.r, away: 0, hip: 0 },
      { t: 3.95, straight: 0, deep: 0 },
    ],
  },
};

const CHANNELS = [
  ...(['l', 'r', 'stance', 'deep', 'narrow', 'hip', 'straight', 'coil'] as const),
  ...(['rFlat', 'lHeel'] as const),
  ...(['lGo', 'rGo', 'hipGo', 'away'] as const),
] as const;
type Ground = Record<(typeof CHANNELS)[number], number>;
/** Twice the recording's own rate. */
const FRAMES_PER_SECOND = 60;
const BLEND_STEPS = 33;
/** The most of its length a leg stretches to. */
const LEG_REACH = 0.97;
/** The highest a stepping foot is lifted (m): a fast, low step. */
const MAX_LIFT = 0.065;
/** The next swing of a chain goes on from this phase of the one before it: its contact. */
const CHAINS_AT = 1;
/** However late it follows, a chained swing keeps no less than the wind-up from here (phase). */
const LATEST_ENTRY = 0.3;
/** A stick's length past the fist (m), for finding the contact. */
const WEAPON = 0.6;
/** A turn of the hips counts as this much of the weapon's way (m per rad), a move of the head (m per m). */
const HIPS_COUNT = 1.5;
const HEAD_COUNT = 2.5;

function groundCurves(keys: readonly GroundKey[]): (t: number) => Ground {
  const curves = CHANNELS.map((c) => {
    const set = keys.filter((k) => k[c] !== undefined).sort((a, b) => a.t - b.t);
    if (set.length === 0) return [c, () => 0] as const;
    if (set.length === 1) return [c, () => set[0]![c]!] as const;
    return [
      c,
      smoothKeys(
        set.map((k) => k.t),
        set.map((k) => k[c]!),
      ),
    ] as const;
  });
  return (t) => Object.fromEntries(curves.map(([c, f]) => [c, f(t)])) as Ground;
}

/** How the fist stands from the shoulder and where the weapon points (the model's axes). */
interface Led {
  fist: Vector3;
  points: Vector3;
}

/** The weapon's way at a phase, or null where it has none. `recorded`: where the recording has it. */
function arcCurve(keys: readonly ArcKey[], recorded: (phase: number) => Led) {
  if (keys.length === 0) return () => null;
  const times = keys.map((k) => k.t);
  // The model's x runs to its left.
  const own = ([x, y, z]: Offset) => new Vector3(-x, y, z);
  const places = keys.map((k): Led =>
    k.fist && k.points ? { fist: own(k.fist), points: own(k.points).normalize() } : recorded(k.t),
  );
  const along = (of: 'fist' | 'points') => {
    const [x, y, z] = [0, 1, 2].map((i) =>
      smoothPath(
        times,
        places.map((p) => p[of].getComponent(i)),
      ),
    );
    return (t: number) => new Vector3(x!(t), y!(t), z!(t));
  };
  const [fist, points] = [along('fist'), along('points')];
  const n = times.length;
  return (t: number) => {
    if (t <= times[0]! || t >= times[n - 1]!) return null;
    // The elbow leaves the recording and comes back to it over the first and the last stretches.
    const own =
      MathUtils.smoothstep(t, times[0]!, times[2]!) *
      (1 - MathUtils.smoothstep(t, times[n - 3]!, times[n - 1]!));
    return { own, fist: fist(t), points: points(t).normalize() };
  };
}

/** A round curve through keys (Catmull-Rom for uneven times): it does not stop at a turning point. */
function smoothPath(times: readonly number[], values: readonly number[]) {
  const n = times.length;
  const slope = (i: number) => {
    const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
    return (values[b]! - values[a]!) / (times[b]! - times[a]!);
  };
  return (t: number): number => {
    let i = 0;
    while (i < n - 2 && t > times[i + 1]!) i++;
    const h = times[i + 1]! - times[i]!;
    const u = MathUtils.clamp((t - times[i]!) / h, 0, 1);
    const [u2, u3] = [u * u, u * u * u];
    return (
      (2 * u3 - 3 * u2 + 1) * values[i]! +
      (u3 - 2 * u2 + u) * h * slope(i) +
      (3 * u2 - 2 * u3) * values[i + 1]! +
      (u3 - u2) * h * slope(i + 1)
    );
  };
}

/** One moment of a recording. */
interface Moment {
  turns: Quaternion[];
  hip: Vector3;
  feet: [Vector3, Vector3];
}

/**
 * The arm that holds no weapon is eased over this many recorded frames either way: it jerks just
 * before the backhand lands, and nothing depends on where it is.
 */
const FREE_ARM = /^(Shoulder|UpperArm|LowerArm|Hand)\.L$/;
const FREE_ARM_EASE = 1;
/**
 * Stretched out ahead of the body it looked stiff: the hand is this much nearer to a relaxed place
 * at its side, from the shoulder (a share of the arm's length).
 */
const FREE_REST = 0.5;
const AT_SIDE = new Vector3(0.22, -0.58, 0.05);

function moment(name: ClipName, frame: number): Moment {
  const c = motion.clips[name];
  const n = motion.bones.length;
  const at = Math.min(c.frames - 1.001, Math.max(0, frame));
  const f = Math.floor(at);
  const u = at - f;
  const turn = (when: number, i: number) => {
    const t = Math.min(c.frames - 1.001, Math.max(0, when));
    const row = Math.floor(t);
    const q = (r: number) => new Quaternion().fromArray(c.quats, (r * n + i) * 4).normalize();
    return q(row).slerp(q(row + 1), t - row);
  };
  const p = (from: number[], i: number, step: number) =>
    new Vector3()
      .fromArray(from, i)
      .lerp(new Vector3().fromArray(from, i + step), u)
      .multiplyScalar(1e-4);
  return {
    turns: motion.bones.map((name, i) =>
      FREE_ARM.test(name)
        ? turn(at - FREE_ARM_EASE, i)
            .slerp(turn(at + FREE_ARM_EASE, i), 0.5)
            .slerp(turn(at, i), 1 / 3)
        : turn(at, i),
    ),
    hip: p(c.hip, f * 3, 3),
    feet: [p(c.feet, f * 6, 6), p(c.feet, f * 6 + 3, 6)],
  };
}

const tail = ([, clip, frame]: readonly [number, ClipName, number]) => [clip, frame] as const;

/** What each arm bone hangs from: they turn the same way round, or the wrist is wrung. */
const HANGS_FROM: Record<string, string> = {
  UpperArm: 'Chest',
  LowerArm: 'UpperArm',
  Hand: 'LowerArm',
};

/** The turn from one moment to another, for each bone: the short way, or the way its parent goes. */
function way(a: Moment, b: Moment): Quaternion[] {
  const out: Quaternion[] = [];
  const of = (name: string): Quaternion => {
    const i = motion.bones.indexOf(name);
    if (out[i]) return out[i];
    const by = b.turns[i]!.clone().multiply(a.turns[i]!.clone().conjugate());
    const [part, side] = name.split('.') as [string, string?];
    const parent = HANGS_FROM[part];
    const like = parent ? of(parent === 'Chest' ? parent : `${parent}.${side}`) : null;
    if ((like ? by.dot(like) : by.w) < 0) by.set(-by.x, -by.y, -by.z, -by.w);
    return (out[i] = by);
  };
  motion.bones.forEach(of);
  return out;
}

/**
 * Between two moments, `w` of the way to the second, each bone turning the way `ways` does. (Both
 * moments move: a wrist that has to turn half round would flip whenever the other way got shorter.)
 */
function between(a: Moment, b: Moment, w: number, ways: readonly Quaternion[]): Moment {
  return {
    turns: a.turns.map((q, i) => {
      const by = b.turns[i]!.clone().multiply(q.clone().conjugate());
      const sign = by.dot(ways[i]!) < 0 ? -1 : 1;
      const axis = new Vector3(by.x, by.y, by.z).multiplyScalar(sign);
      const angle = 2 * Math.atan2(axis.length(), by.w * sign);
      return new Quaternion().setFromAxisAngle(axis.normalize(), angle * w).multiply(q);
    }),
    hip: a.hip.clone().lerp(b.hip, w),
    feet: [a.feet[0].clone().lerp(b.feet[0], w), a.feet[1].clone().lerp(b.feet[1], w)],
  };
}

/** Bones turned to point as the recording's do; the others keep their own rest shape. */
const FEET = QUATERNIUS_GAIT_BONES.legs.map((l) => l[2]);
const LEGS = /^(Hips|UpperLeg|LowerLeg|Foot)/;
const SPINE: Record<string, number> = { Abdomen: 0.5 };
const SIDE = new Vector3(1, 0, 0);
const UPRIGHT = new Vector3(0, 1, 0);
/** The way the weapon arm's elbow hangs. */
const ELBOW = new Vector3(-0.5, -0.8, -0.3);
const AIMED = /^(UpperArm|LowerArm|Hand|UpperLeg|LowerLeg)/;

/** A pose to set off from: each bone's own turn and place, and where the soles stand. */
interface Held {
  readonly quats: readonly Quaternion[];
  readonly places: readonly Vector3[];
  readonly soles: readonly Vector3[];
}

/** How a swing leaves the body for the next: per version (near, far). */
interface Stood {
  readonly name: string;
  readonly own: readonly [number, number];
  readonly held: readonly [Held, Held];
}

type SwingOptions = ConstructorParameters<typeof GaitBuilder>[2] & {
  /** How the body stands in the game (its first frame): what a first swing sets off from. */
  idle?: AnimationClip | undefined;
};

class CapturedBuilder extends GaitBuilder {
  private readonly rest = new Map<string, Quaternion>();
  /** The recorded moment each phase of the swing built last shows (null: of another recording). */
  private shown: ((phase: number) => number | null) | null = null;
  /** How the body stands: what a chain's first swing sets off from. */
  private readonly idle: Held;

  constructor(
    model: Object3D,
    restWorld: ReadonlyMap<string, { q: Quaternion; dir: Vector3 | null }>,
    options: SwingOptions,
  ) {
    super(model, QUATERNIUS_GAIT_BONES, options);
    motion.bones.forEach((name, i) => {
      const { q, dir } = restWorld.get(name)!;
      const out = q.clone();
      if (dir && AIMED.test(name))
        out.premultiply(
          new Quaternion().setFromUnitVectors(
            dir,
            new Vector3().fromArray(motion.rest.dirs[i]!).normalize(),
          ),
        );
      this.rest.set(name, out);
    });
    this.reset();
    const stop = options.idle ? poseAtStart(model, options.idle) : () => {};
    model.updateMatrixWorld(true);
    this.idle = this.hold(this.soles.map((p) => p.setY(0)));
    stop();
    this.reset();
  }

  private hold(soles: readonly Vector3[]): Held {
    return {
      quats: this.all.map((b) => b.quaternion.clone()),
      places: this.all.map((b) => b.position.clone()),
      soles,
    };
  }

  /**
   * Take the pose the model holds back towards `start`: all of it at `share` 0, none at 1. The
   * feet are put back on `soles`, so nothing that stands is dragged.
   */
  private setOff(start: Held, share: number, soles: readonly Vector3[]): void {
    this.all.forEach((b, i) => {
      b.quaternion.slerpQuaternions(start.quats[i]!, b.quaternion.clone(), share);
      b.position.lerpVectors(start.places[i]!, b.position.clone(), share);
    });
    this.model.updateMatrixWorld(true);
    this.standOn(
      this.legs.map(({ bones: [, , foot] }, i) => {
        const world = foot.getWorldQuaternion(new Quaternion());
        const ankle = soles[i]!.clone().sub(this.sole(i as 0 | 1, world));
        return ankle.setY(soles[i]!.y - this.under(i as 0 | 1, world));
      }),
    );
  }

  /**
   * Bend the legs so the ankles are at `ankles`, the feet turned as they are. Where a leg is too
   * short the hips sink, as a body's do: a leg stretched to its end snaps straight.
   */
  private standOn(ankles: readonly Vector3[]): void {
    const at = (b: Bone) => b.getWorldPosition(new Vector3());
    let sink = 0;
    this.legs.forEach(({ bones: [thigh], l1, l2 }, i) => {
      const hip = at(thigh);
      const ankle = ankles[i]!;
      const flat = Math.hypot(hip.x - ankle.x, hip.z - ankle.z);
      const up = Math.sqrt(Math.max(0, (LEG_REACH * (l1 + l2)) ** 2 - flat * flat));
      sink = Math.max(sink, hip.y - ankle.y - up);
    });
    const turned = this.legs.map(({ bones }) => bones[2].getWorldQuaternion(new Quaternion()));
    if (sink > 0) this.placeHips(at(this.hips).setY(at(this.hips).y - sink));
    this.legs.forEach(({ bones: [thigh, shin, foot], l1, l2 }, i) => {
      const [hip, knee, old] = [at(thigh), at(shin), at(foot)];
      // The knee keeps the way it bends in the recording, and always bends forwards.
      const pole = knee.clone().sub(hip).add(knee.clone().sub(old)).normalize();
      pole.z += 0.5;
      const kneeTo = new Vector3();
      const ankleTo = new Vector3();
      solveTwoBone(hip, l1, l2, ankles[i]!, pole, kneeTo, ankleTo);
      aimBone(thigh, hip, knee, kneeTo);
      aimBone(shin, at(shin), at(foot), ankleTo);
      setWorldQuaternion(foot, turned[i]!);
      foot.updateMatrixWorld(true);
    });
  }

  private poseMoment(
    m: Moment,
    g: Ground,
    was: number,
    own: number,
    fist: Vector3 | null,
    soles: readonly (Vector3 | null)[] = [],
    bend = 1,
  ): void {
    this.reset();
    this.curlFingers(1, 2.1);
    this.curlFingers(0, 1.2);
    motion.bones.forEach((name, i) => {
      const b = bone(this.model, name);
      const world = m.turns[i]!.clone().multiply(this.rest.get(name)!);
      // Every bone above the waist tips back together about the body's side to side.
      if (g.straight && !LEGS.test(name))
        world.premultiply(
          new Quaternion().setFromAxisAngle(
            SIDE,
            (-g.straight * (SPINE[name] ?? 1) * Math.PI) / 180,
          ),
        );
      if (g.rFlat && name === 'Foot.R') world.slerp(this.rest.get(name)!, g.rFlat);
      if (g.lHeel && name === 'Foot.L')
        world
          .slerp(this.rest.get(name)!, Math.min(1, g.lHeel / 20))
          .premultiply(new Quaternion().setFromAxisAngle(SIDE, (g.lHeel * Math.PI) / 180));
      // Wound up to the weapon's side, the hips half as far.
      if (g.coil && (name === 'Hips' || !LEGS.test(name)))
        world.premultiply(
          new Quaternion().setFromAxisAngle(
            UPRIGHT,
            (-g.coil * (name === 'Hips' ? 0.5 : 1) * Math.PI) / 180,
          ),
        );
      setWorldQuaternion(b, world);
      b.updateMatrixWorld(true);
    });
    const k = this.legLength / motion.rest.leg;
    const [L, R] = m.feet;
    const mean = (L.z + R.z) / 2;
    const s = g.stance;
    const stood = (go: number) => (was + (own - was) * go) * g.away;
    const low = motion.rest.hip[1]! - m.hip.y;
    const place = new Vector3(
      m.hip.x * k,
      -low * g.deep * k,
      stood(g.hipGo) + (g.l + g.r) / 2 + g.hip + (m.hip.z - mean) * s * k,
    );
    this.placeHips(this.restHip.clone().add(place.multiplyScalar(1 / this.scale)));
    this.standOn(
      this.legs.map((leg, i) => {
        const world = leg.bones[2].getWorldQuaternion(new Quaternion());
        const from = m.feet[i]!;
        const ankle = new Vector3(
          MathUtils.lerp((from.x * k) / this.scale, leg.restAnkle.x, g.narrow),
          leg.restAnkle.y + ((from.y - motion.rest.ankle[1]!) * k) / this.scale,
          leg.restAnkle.z + (i === 0 ? g.l + stood(g.lGo) : g.r + stood(g.rGo)) / this.scale,
        );
        const sole = soles[i];
        if (!sole) return ankle;
        const now = this.sole(i as 0 | 1, world).add(ankle);
        // The lowest of its ends on the ground, or as high as the step lifts it.
        return ankle.set(
          ankle.x + sole.x - now.x,
          sole.y - this.under(i as 0 | 1, world),
          ankle.z + sole.z - now.z,
        );
      }),
    );
    if (fist) this.relaxFreeArm();
    if (fist && (fist.lengthSq() > 1e-8 || bend < 1)) this.moveFist(fist, bend);
  }

  /** How far the lowest end of a sole turned as `world` is above the ankle (below 0: under it). */
  private under(i: 0 | 1, world: Quaternion): number {
    const foot = this.legs[i]!.bones[2];
    const size = foot.getWorldScale(new Vector3());
    return Math.min(
      ...findSoles(this.model, FEET)!.points[i]!.map(
        (p) => p.clone().multiply(size).applyQuaternion(world).y,
      ),
    );
  }

  /** From the ankle to the toe end of a sole turned as `world` (model units, unscaled). */
  private sole(i: 0 | 1, world: Quaternion): Vector3 {
    const foot = this.legs[i]!.bones[2];
    const toe = findSoles(this.model, FEET)!.points[i]![1].clone();
    return toe.multiply(foot.getWorldScale(new Vector3())).applyQuaternion(world);
  }

  /** Where the soles are in the pose the model holds. */
  private get soles(): Vector3[] {
    return this.legs.map(({ bones: [, , foot] }, i) =>
      this.sole(i as 0 | 1, foot.getWorldQuaternion(new Quaternion())).add(
        foot.getWorldPosition(new Vector3()),
      ),
    );
  }

  /**
   * Draw the weapon fist in to `bend` of its distance from the shoulder, then move it by `by` (m);
   * the way it is turned is kept. Drawn in along the arm's own line, the arm cannot flip over.
   */
  private relaxFreeArm(): void {
    const [upper, lower, hand] = QUATERNIUS_GAIT_BONES.arms[0]!.map((n) =>
      bone(this.model, n).getWorldPosition(new Vector3()),
    ) as [Vector3, Vector3, Vector3];
    const length = upper.distanceTo(lower) + lower.distanceTo(hand);
    const by = upper.clone().addScaledVector(AT_SIDE, length).sub(hand);
    this.moveFist(by.multiplyScalar(FREE_REST * this.scale), 1, 0);
  }

  private moveFist(by: Vector3, bend: number, arm: 0 | 1 = 1): void {
    const [upper, lower, hand] = QUATERNIUS_GAIT_BONES.arms[arm]!.map((n) =>
      bone(this.model, n),
    ) as [Bone, Bone, Bone];
    const at = (b: Bone) => b.getWorldPosition(new Vector3());
    const turned = hand.getWorldQuaternion(new Quaternion());
    const [shoulder, elbow, wrist] = [at(upper), at(lower), at(hand)];
    const pole = elbow
      .clone()
      .sub(shoulder)
      .add(elbow.clone().sub(wrist))
      .normalize()
      .add(new Vector3(arm ? -0.3 : 0.3, -0.45, -0.1));
    const elbowTo = new Vector3();
    const wristTo = new Vector3();
    solveTwoBone(
      shoulder,
      shoulder.distanceTo(elbow),
      elbow.distanceTo(wrist),
      shoulder
        .clone()
        .lerp(wrist, bend)
        .addScaledVector(by, 1 / this.scale),
      pole,
      elbowTo,
      wristTo,
    );
    aimBone(upper, shoulder, elbow, elbowTo);
    aimBone(lower, at(lower), at(hand), wristTo);
    setWorldQuaternion(hand, turned);
    hand.updateMatrixWorld(true);
  }

  /** Where the pose the model holds has the weapon. */
  private led(): Led {
    const [upper, , hand] = QUATERNIUS_GAIT_BONES.arms[1]!.map((n) =>
      bone(this.model, n).getWorldPosition(new Vector3()),
    ) as [Vector3, Vector3, Vector3];
    const { dx, dy, dz } = this.weapon();
    return { fist: hand.sub(upper).multiplyScalar(this.scale), points: new Vector3(dx, dy, dz) };
  }

  /** Lead the weapon to its place on the way (`ArcKey`): the arm bends for it, then the wrist turns. */
  private leadWeapon(to: Led & { own: number }): void {
    const [upper, lower, hand] = QUATERNIUS_GAIT_BONES.arms[1]!.map((n) => bone(this.model, n)) as [
      Bone,
      Bone,
      Bone,
    ];
    const at = (b: Bone) => b.getWorldPosition(new Vector3());
    const [shoulder, elbow, wrist] = [at(upper), at(lower), at(hand)];
    const [l1, l2] = [shoulder.distanceTo(elbow), elbow.distanceTo(wrist)];
    const reach = to.fist.clone().multiplyScalar(1 / this.scale);
    reach.clampLength(0, (l1 + l2) * 0.98);
    const pole = elbow
      .clone()
      .sub(shoulder)
      .add(elbow.clone().sub(wrist))
      .normalize()
      .lerp(ELBOW, 0.6 * to.own);
    const [elbowTo, wristTo] = [new Vector3(), new Vector3()];
    solveTwoBone(shoulder, l1, l2, reach.add(shoulder), pole, elbowTo, wristTo);
    aimBone(upper, shoulder, elbow, elbowTo);
    aimBone(lower, at(lower), at(hand), wristTo);
    hand.updateMatrixWorld(true);
    // The wrist does the rest, the short way from how the forearm holds it.
    const turn = new Quaternion().setFromUnitVectors(this.led().points, to.points);
    setWorldQuaternion(hand, hand.getWorldQuaternion(new Quaternion()).premultiply(turn));
    hand.updateMatrixWorld(true);
  }

  private joint(name: string): { y: number; z: number } {
    const p = bone(this.model, name).getWorldPosition(new Vector3()).multiplyScalar(this.scale);
    return { y: p.y, z: p.z };
  }

  private weapon(): WeaponPose {
    const grip = gripFrame(this.model)!;
    const hand = bone(this.model, 'Hand.R');
    const p = hand.localToWorld(grip.point.clone()).multiplyScalar(this.scale);
    const d = grip.axis.clone().applyQuaternion(hand.getWorldQuaternion(new Quaternion()));
    return { x: p.x, y: p.y, z: p.z, dx: d.x, dy: d.y, dz: d.z };
  }

  /** Where `spec` takes up the swing built before it, at each phase of that one (`FOLLOWED`). */
  private taken(spec: CapturedSpec): number[] {
    const keys = spec.carry?.times ?? spec.times;
    const swing: SwingSpec = { seconds: spec.seconds };
    const mine = keys.filter((k) => k[1] === spec.contact[0]);
    const clock = moving(
      mine.map((k) => phaseSeconds(swing, k[0])),
      mine.map((k) => k[2]),
    );
    let entry = 0;
    return Array.from({ length: 81 }, (_, i) => {
      const frame = this.shown!(MathUtils.lerp(...FOLLOWED, i / 80));
      if (frame !== null)
        while (entry < LATEST_ENTRY && clock(phaseSeconds(swing, entry)) < frame) entry += 0.005;
      return entry;
    });
  }

  buildSwing(name: string, spec: CapturedSpec, before: Stood | null) {
    const swing: SwingSpec = { seconds: spec.seconds, early: spec.early ?? 0 };
    const seconds = phaseSeconds(swing, 4);
    const frames = Math.ceil(seconds * FRAMES_PER_SECOND) + 1;
    const movers = [this.hips, ...this.riders];
    const ground = groundCurves(spec.ground);
    let frameAt: ((phase: number) => number | null) | null = null;
    const bake = (
      start: Held,
      from: number,
      ahead: number,
      offset: Offset,
      upright: number,
      bend: number,
    ) => {
      const at = (phase: number): Ground => {
        const g = ground(phase);
        return { ...g, straight: g.straight + upright * g.away * Math.min(1, phase / 0.6) };
      };
      const fist = (phase: number) => new Vector3(...offset).multiplyScalar(contactShare(phase));
      const bent = (phase: number) => 1 - (1 - bend) * contactShare(phase);
      this.poseMoment(moment(...spec.contact), at(1), 0, 0, fist(1), [], bent(1));
      const own = ahead - touchDistance(this.weapon(), WEAPON);
      const contact = spec.contact[1];
      // Each stretch of one recording has its own smooth clock.
      const all = [...spec.times, [1, spec.contact[0], contact] as const].sort(
        (a, b) => a[0] - b[0],
      );
      const clocks = new Map<ClipName, (s: number) => number>();
      for (const clip of new Set(all.map((k) => k[1]))) {
        const mine = all.filter((k) => k[1] === clip);
        const first = mine[0]!;
        // Begins where the stretch before it ends.
        const before = all[all.indexOf(first) - 1];
        const keysOf = before && first[2] > 0 ? [[before[0], clip, 0] as const, ...mine] : mine;
        const t = keysOf.map((k) => phaseSeconds(swing, k[0]));
        const v = keysOf.map((k) => k[2]);
        clocks.set(
          clip,
          t.length > 2
            ? moving(t, v)
            : (s) =>
                v[0]! + ((v.at(-1)! - v[0]!) * (s - t[0]!)) / Math.max(1e-6, t.at(-1)! - t[0]!),
        );
      }
      const carried = spec.carry && {
        at: moving(
          spec.carry.times.map((k) => phaseSeconds(swing, k[0])),
          spec.carry.times.map((k) => k[2]),
        ),
        ways: way(moment(...tail(spec.carry.times.at(-1)!)), moment(...tail(spec.times[0]!))),
      };
      const showing = (phase: number): ClipName => {
        let clip = all[0]![1];
        for (const k of all) if (k[1] !== clip && phase > all[all.indexOf(k) - 1]![0]) clip = k[1];
        return clip;
      };
      frameAt = (phase) =>
        showing(phase) === spec.contact[0]
          ? clocks.get(spec.contact[0])!(phaseSeconds(swing, phase))
          : null;
      const quats = new Float32Array(frames * this.all.length * 4);
      const positions = new Float32Array(frames * movers.length * 3);
      const travel = new Float32Array(frames);
      const tip = new Vector3();
      const hips = new Quaternion();
      const head = new Vector3();
      const recorded = (phase: number, soles: (Vector3 | null)[] = []) => {
        const clip = showing(phase);
        const when = clocks.get(clip)!(phaseSeconds(swing, phase));
        let m = moment(clip, when);
        const { carry } = spec;
        if (carry && phase < carry.into[1]) {
          const w = MathUtils.smoothstep(phase, ...carry.into);
          const old = moment(carry.times[0]![1], carried!.at(phaseSeconds(swing, phase)));
          m = between(old, m, w, carried!.ways);
        }
        this.poseMoment(m, at(phase), from, own, fist(phase), soles, bent(phase));
      };
      const arc = arcCurve(spec.arc ?? [], (phase) => {
        recorded(phase);
        return this.led();
      });
      const pose = (phase: number, soles: (Vector3 | null)[] = []) => {
        recorded(phase, soles);
        const led = arc(phase);
        if (led) this.leadWeapon(led);
      };
      const landed = (phase: number, i: number) => {
        pose(phase);
        return this.soles[i]!.setY(0);
      };
      // Where each foot stands: where the swing before left it, then where each step lands.
      const feet = ([spec.steps.l, spec.steps.r] as const).map((steps, i) => {
        return { steps, stands: [start.soles[i]!, ...steps.map(([, down]) => landed(down, i))] };
      });
      /** Where a sole is, and in `y` how far it is lifted. */
      const soleAt = (phase: number, i: number): Vector3 => {
        const { steps, stands } = feet[i]!;
        const n = steps.findIndex(([, down]) => phase < down);
        if (n < 0) return stands.at(-1)!;
        const [up, down] = steps[n]!;
        const from = stands[n]!;
        if (phase <= up) return from;
        const u = (phase - up) / (down - up);
        const to = stands[n + 1]!;
        const lift = Math.min(MAX_LIFT, 0.04 + 0.12 * from.distanceTo(to) * this.scale);
        return from
          .clone()
          .lerp(to, MathUtils.smoothstep(u, 0.12, 0.88))
          .setY(
            (lift / this.scale) *
              MathUtils.smoothstep(u, 0, 0.22) *
              (1 - MathUtils.smoothstep(u, 0.65, 1)),
          );
      };
      const settle = (phase: number) => {
        const soles = [soleAt(phase, 0), soleAt(phase, 1)];
        pose(phase, soles);
        const u = phase / spec.leaves;
        if (u < 1) this.setOff(start, u * u * (3 - 2 * u), soles);
        return soles;
      };
      for (let f = 0; f < frames; f++) {
        const s = (f / (frames - 1)) * seconds;
        const phase = secondsPhase(swing, s);
        settle(phase);
        this.model.updateMatrixWorld(true);
        const { x, y, z, dx, dy, dz } = this.weapon();
        const end = new Vector3(dx, dy, dz).multiplyScalar(WEAPON).add(new Vector3(x, y, z));
        const top = bone(this.model, 'Head').getWorldPosition(new Vector3());
        if (f > 0)
          travel[f] =
            travel[f - 1]! +
            Math.hypot(
              tip.distanceTo(end),
              HIPS_COUNT * hips.angleTo(this.hips.quaternion),
              HEAD_COUNT * head.distanceTo(top),
            );
        head.copy(top);
        hips.copy(this.hips.quaternion);
        tip.copy(end);
        this.all.forEach((b, i) => b.quaternion.toArray(quats, (f * this.all.length + i) * 4));
        movers.forEach((b, i) => b.position.toArray(positions, (f * movers.length + i) * 3));
      }
      return { quats, positions, travel, own, held: this.hold(settle(CHAINS_AT)) };
    };
    const near = bake(
      before?.held[0] ?? this.idle,
      before?.own[0] ?? 0,
      spec.at[0],
      spec.fist[0],
      spec.upright,
      spec.bend,
    );
    const far = bake(
      before?.held[1] ?? this.idle,
      before?.own[1] ?? 0,
      spec.at[1],
      spec.fist[1],
      0,
      1,
    );
    const follows = before && this.shown ? { motion: before.name, at: this.taken(spec) } : null;
    this.shown = frameAt;
    const at = (phaseSeconds(swing, 1) / seconds) * (frames - 1);
    const n = this.all.length;
    const f = Math.floor(at);
    const u = at - f;
    const turned = (from: Float32Array, i: number) =>
      new Quaternion()
        .fromArray(from, (f * n + i) * 4)
        .slerp(new Quaternion().fromArray(from, ((f + 1) * n + i) * 4), u);
    const placed = (from: Float32Array, i: number) =>
      new Vector3()
        .fromArray(from, (f * movers.length + i) * 3)
        .lerp(new Vector3().fromArray(from, ((f + 1) * movers.length + i) * 3), u);
    const bends: BendPoints[] = [];
    const contacts = Array.from({ length: BLEND_STEPS }, (_, step) => {
      const w = step / (BLEND_STEPS - 1);
      this.all.forEach((b, i) =>
        b.quaternion.copy(turned(near.quats, i)).slerp(turned(far.quats, i), w),
      );
      movers.forEach((b, i) =>
        b.position.copy(placed(near.positions, i)).lerp(placed(far.positions, i), w),
      );
      this.model.updateMatrixWorld(true);
      bends.push({ waist: this.joint('Abdomen'), shoulder: this.joint('UpperArm.R') });
      return this.weapon();
    });
    this.reset();
    const clip: SwingClip = {
      name,
      spec: swing,
      seconds,
      frames,
      bones: this.all.map((b) => b.name),
      quats: near.quats,
      positions: near.positions,
      moved: movers.map((b) => b.name),
      far: { quats: far.quats, positions: far.positions },
      contacts,
      bends,
      ...(follows ? { follows, travel: near.travel } : {}),
      ...(spec.lunge ? { lunge: spec.steps } : {}),
    };
    return {
      clip,
      stood: { name, own: [near.own, far.own], held: [near.held, far.held] } as Stood,
    };
  }
}

/** A smooth clock through (seconds, frame) keys that keeps moving at both ends. */
function moving(t: number[], v: number[]): (s: number) => number {
  const first = (v[1]! - v[0]!) / (t[1]! - t[0]!);
  const last = (v.at(-1)! - v.at(-2)!) / (t.at(-1)! - t.at(-2)!);
  const f = smoothKeys(
    [t[0]! - 0.1, ...t, t.at(-1)! + 0.1],
    [v[0]! - 0.1 * first, ...v, v.at(-1)! + 0.1 * last],
  );
  return f;
}

export function buildCapturedSwings(
  model: Object3D,
  options: SwingOptions,
): Readonly<Record<string, SwingClip>> {
  model.updateMatrixWorld(true);
  const child: Record<string, string> = {
    UpperArm: 'LowerArm',
    LowerArm: 'Hand',
    Hand: 'Middle2',
    UpperLeg: 'LowerLeg',
    LowerLeg: 'Foot',
  };
  const rest = new Map(
    motion.bones.map((name) => {
      const b = bone(model, name);
      const [part, side] = name.split('.') as [string, string?];
      const next = side && child[part] ? bone(model, `${child[part]}.${side}`) : null;
      const dir = next
        ? next.getWorldPosition(new Vector3()).sub(b.getWorldPosition(new Vector3())).normalize()
        : null;
      return [name, { q: b.getWorldQuaternion(new Quaternion()), dir }] as const;
    }),
  );
  const builder = new CapturedBuilder(model, rest, options);
  const out: Record<string, SwingClip> = {};
  let stood: Stood | null = null;
  for (const [name, spec] of Object.entries(CAPTURED)) {
    const built: { clip: SwingClip; stood: Stood } = builder.buildSwing(name, spec, stood);
    out[name] = built.clip;
    stood = built.stood;
  }
  // The rest have no recording, they are the body's own (`blow-body.ts`): of this one they have the clock.
  for (const name of Object.keys(PLANS)) out[name] ??= { ...out['forehand']!, name };
  builder.dispose();
  return out;
}
