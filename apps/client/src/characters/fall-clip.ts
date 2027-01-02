/**
 * The fall of one struck down (#310), authored on each body at load. The pack's own fall knelt
 * bolt upright for a second, tipped over like a board in a tenth of one, and kicked its shins up
 * once it lay there. A body that gives way comes down in pieces instead, each where the one before
 * it landed: the knees, a hip, a shoulder, the head, with a small bounce, and an arm that knows
 * nothing of it and arrives last.
 *
 * It goes over to the right and forward. Limbs are given as the way each points, so where they lie
 * is where they were put on every body; `groundToBody` then keeps the lowest point on the ground.
 */
import {
  AnimationClip,
  type Bone,
  Matrix4,
  type Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from 'three';
import { bone, GaitBuilder, QUATERNIUS_GAIT_BONES, setWorldQuaternion } from './gait';
import { smoothKeys } from './swing';

export const FALL_CLIP = 'fall down';
export const FALL_BACK_CLIP = 'fall back';

/** Which way it goes over, right of straight ahead (radians). */
export const GOES_OVER = Math.PI / 4;
/**
 * One with their head lower than the first of these (m) is bent double. They begin the fall over the knees
 * that far into it (s), at the second that much further. From the start of it, or over backwards, they got
 * up first, by half a metre, and then fell. And it comes down on its knees with its back straight: begun
 * there, they sat up for it. So they are past that, and already going over.
 */
const BENT = [1.38, 1.2] as const;
const INTO_IT = [0.3, 0.45] as const;

/** One with their head at `height` falls over their knees from here on (s); null: they stand. */
export function crumplesFrom(height: number): number | null {
  if (!(height < BENT[0])) return null;
  const much = Math.min(1, (BENT[0] - height) / (BENT[0] - BENT[1]));
  return INTO_IT[0] + (INTO_IT[1] - INTO_IT[0]) * much;
}

/** Over backwards they come through these heights of the head (m) in so long (s): one who stands low begins there. */
const LOW = [1.48, 1.2] as const;
const INTO_BACK = 0.13;

/** One with their head at `height` goes over backwards from here on (s). */
export function goesBackFrom(height: number): number {
  return INTO_BACK * Math.min(1, Math.max(0, (LOW[0] - height) / (LOW[0] - LOW[1])));
}
const FPS = 30;

/** The way a bone points: along the way the body goes over, up, and to the side the belly faces. */
type Way = readonly [over: number, up: number, side: number];

/** What of the body the ground holds. */
type On = 'left' | 'right' | 'both' | 'seat';

/** One moment of the fall. */
interface Key {
  /** Seconds in. */
  t: number;
  /** Over from upright (degrees): the pelvis, the chest and the head. */
  over: readonly [pelvis: number, chest: number, head: number];
  /** Turned about the body's own length, belly up (+) or down (degrees): the same three. */
  turned: readonly [pelvis: number, chest: number, head: number];
  /** Thigh and shin, upper arm and forearm of each side, left (which ends on top) then right. */
  legs: readonly [readonly [Way, Way], readonly [Way, Way]];
  arms: readonly [readonly [Way, Way], readonly [Way, Way]];
  /** How far the feet point away from the shins (degrees; 90: standing flat). */
  feet: readonly [left: number, right: number];
}

const KEYS: readonly Key[] = [
  {
    t: 0,
    over: [2, 4, 4],
    turned: [0, 0, 0],
    legs: [
      [
        [0.12, -1, 0.1],
        [-0.16, -1, -0.14],
      ],
      [
        [0.1, -1, 0.1],
        [-0.14, -1, -0.14],
      ],
    ],
    arms: [
      [
        [-0.2, -1, 0.05],
        [0.05, -1, 0.35],
      ],
      [
        [0.05, -1, -0.2],
        [0.35, -1, 0.05],
      ],
    ],
    feet: [80, 80],
  },
  // The knees give first: the back still goes with the blow (`HitJolt`), and folds only after it.
  // (Folding at once took the blow back: they stood straight, and then knelt down tidily.)
  {
    t: 0.16,
    over: [6, 10, 14],
    turned: [0, 0, 0],
    legs: [
      [
        [0.5, -0.72, 0.5],
        [-0.52, -0.72, -0.46],
      ],
      [
        [0.54, -0.68, 0.48],
        [-0.54, -0.64, -0.54],
      ],
    ],
    arms: [
      [
        [-0.3, -1, 0.1],
        [-0.1, -1, 0.3],
      ],
      [
        [-0.1, -1, -0.25],
        [0.15, -1, 0],
      ],
    ],
    feet: [66, 60],
  },
  // On the right knee, a moment later on both: the shins on the ground behind them. (The ankles are higher
  // than the knees: a boot is thicker than a knee, and its toe held the knees up off the ground.)
  {
    t: 0.26,
    over: [10, 38, 54],
    turned: [0, 8, 6],
    legs: [
      [
        [0.5, -0.7, 0.52],
        [-0.7, -0.12, -0.66],
      ],
      [
        [0.36, -0.86, 0.36],
        [-0.7, 0.12, -0.7],
      ],
    ],
    arms: [
      [
        [-0.42, -0.85, 0.3],
        [-0.3, -0.95, 0.35],
      ],
      [
        [-0.1, -0.98, -0.2],
        [0.1, -0.98, 0.1],
      ],
    ],
    feet: [24, 14],
  },
  {
    t: 0.35,
    over: [10, 50, 72],
    turned: [4, 14, 8],
    legs: [
      [
        [0.12, -1, 0.14],
        [-0.7, 0.12, -0.7],
      ],
      [
        [0.2, -0.94, 0.26],
        [-0.7, 0.14, -0.7],
      ],
    ],
    arms: [
      [
        [-0.42, -0.78, 0.45],
        [-0.3, -0.85, 0.5],
      ],
      [
        [0.05, -0.98, -0.1],
        [0.25, -0.95, 0.15],
      ],
    ],
    feet: [14, 12],
  },
  // The knees stay where they are, and the body sinks beside them on the hip; the hand on that side
  // goes out for the ground.
  {
    t: 0.5,
    over: [42, 60, 68],
    turned: [10, 2, 0],
    legs: [
      [
        [-0.42, -0.62, 0.66],
        [-0.76, 0.11, -0.64],
      ],
      [
        [-0.5, -0.56, 0.66],
        [-0.76, 0.12, -0.64],
      ],
    ],
    arms: [
      [
        [-0.45, -0.35, 0.82],
        [-0.25, -0.5, 0.85],
      ],
      [
        [0.4, -0.86, 0.1],
        [0.66, -0.66, 0.36],
      ],
    ],
    feet: [16, 14],
  },
  // The shoulder: the arm under it gives way at once.
  {
    t: 0.68,
    over: [82, 80, 64],
    turned: [16, -4, -6],
    legs: [
      [
        [-0.62, -0.3, 0.74],
        [-0.9, -0.02, -0.4],
      ],
      [
        [-0.7, -0.1, 0.7],
        [-0.86, 0.06, -0.5],
      ],
    ],
    arms: [
      [
        [-0.18, 0.1, 0.98],
        [0, 0.3, 0.95],
      ],
      [
        [0.62, -0.24, 0.74],
        [0.9, -0.14, 0.4],
      ],
    ],
    feet: [20, 20],
  },
  // The head, as the chest comes up off the ground again by a hand's breadth; the legs slide out long.
  {
    t: 0.78,
    over: [88, 79, 88],
    turned: [14, -10, -14],
    legs: [
      [
        [-0.72, -0.26, 0.64],
        [-0.95, -0.1, -0.24],
      ],
      [
        [-0.84, -0.07, 0.5],
        [-0.93, -0.02, -0.36],
      ],
    ],
    arms: [
      [
        [-0.1, -0.12, 0.98],
        [0.2, 0.22, 0.95],
      ],
      [
        [0.6, -0.12, 0.78],
        [0.92, -0.08, 0.38],
      ],
    ],
    feet: [24, 22],
  },
  // Down for good, and the loose arm drops over in front.
  {
    t: 0.92,
    over: [89, 88, 92],
    turned: [4, -20, -24],
    legs: [
      [
        [-0.84, -0.24, 0.48],
        [-0.98, -0.08, -0.14],
      ],
      [
        [-0.94, -0.04, 0.32],
        [-0.97, -0.02, -0.22],
      ],
    ],
    arms: [
      [
        [0, -0.2, 0.96],
        [0.32, 0.1, 0.94],
      ],
      [
        [0.58, -0.1, 0.8],
        [0.93, -0.06, 0.36],
      ],
    ],
    feet: [30, 24],
  },
  {
    t: 1.05,
    over: [90, 88, 93],
    turned: [-4, -26, -28],
    legs: [
      [
        [-0.88, -0.22, 0.4],
        [-0.99, -0.06, -0.1],
      ],
      [
        [-0.97, -0.03, 0.22],
        [-0.98, -0.02, -0.16],
      ],
    ],
    arms: [
      [
        [0.03, -0.3, 0.9],
        [0.42, -0.06, 0.9],
      ],
      [
        [0.57, -0.1, 0.81],
        [0.94, -0.05, 0.34],
      ],
    ],
    feet: [34, 26],
  },
  // It settles.
  {
    t: 1.27,
    over: [90, 89, 93],
    turned: [-8, -30, -32],
    legs: [
      [
        [-0.9, -0.2, 0.36],
        [-0.99, -0.05, -0.08],
      ],
      [
        [-0.98, -0.03, 0.18],
        [-0.98, -0.02, -0.14],
      ],
    ],
    arms: [
      [
        [0.04, -0.27, 0.92],
        [0.46, -0.05, 0.88],
      ],
      [
        [0.57, -0.1, 0.81],
        [0.94, -0.05, 0.34],
      ],
    ],
    feet: [34, 26],
  },
];

/**
 * Struck from the front it goes over backwards, away from the blow: head and chest first, one foot
 * and then the other catches it, the knees give, and it comes down on its seat, its back and its
 * head, fastest just before each. Here `over` is the way the blow goes, and `side` its own right.
 */
const BACK_KEYS: readonly Key[] = [
  {
    t: 0,
    over: [2, 6, 8],
    turned: [0, 0, 0],
    legs: [
      [
        [-0.14, -1, -0.06],
        [0.14, -1, -0.02],
      ],
      [
        [-0.1, -1, 0.06],
        [0.16, -1, 0.02],
      ],
    ],
    arms: [
      [
        [0.05, -1, -0.25],
        [-0.4, -1, -0.1],
      ],
      [
        [0.05, -1, 0.25],
        [-0.4, -1, 0.1],
      ],
    ],
    feet: [98, 99],
  },
  // Head and chest are thrown back at once; the arms are left behind, and the right foot goes after them.
  {
    t: 0.07,
    over: [13, 17, 24],
    turned: [4, 12, 20],
    legs: [
      [
        [-0.32, -1, -0.1],
        [-0.02, -1, -0.04],
      ],
      [
        [-0.12, -1, 0.12],
        [1, -0.1, 0.1],
      ],
    ],
    arms: [
      [
        [-0.7, -0.7, -0.25],
        [-0.95, -0.3, -0.1],
      ],
      [
        [-0.55, -0.8, 0.3],
        [-0.9, -0.4, 0.2],
      ],
    ],
    feet: [89, 100],
  },
  // It comes down far behind, but the body is past it already.
  {
    t: 0.15,
    over: [27, 31, 36],
    turned: [8, 16, 20],
    legs: [
      [
        [-0.58, -0.82, -0.12],
        [-0.2, -0.98, -0.04],
      ],
      [
        [-0.04, -1, 0.14],
        [0.52, -0.86, 0.1],
      ],
    ],
    arms: [
      [
        [-0.85, -0.45, -0.35],
        [-0.98, 0, -0.2],
      ],
      [
        [-0.7, -0.65, 0.4],
        [-0.95, -0.25, 0.3],
      ],
    ],
    feet: [68, 104],
  },
  // The left one follows, the knees giving all the while.
  {
    t: 0.23,
    over: [36, 43, 40],
    turned: [8, 13, 14],
    legs: [
      [
        [-0.85, -0.53, -0.18],
        [0.42, -0.9, -0.06],
      ],
      [
        [-0.5, -0.86, 0.2],
        [0.6, -0.8, 0.1],
      ],
    ],
    arms: [
      [
        [-0.8, -0.4, -0.5],
        [-0.95, 0.15, -0.35],
      ],
      [
        [-0.6, -0.7, 0.45],
        [-0.85, -0.45, 0.4],
      ],
    ],
    feet: [88, 106],
  },
  // Neither holds.
  {
    t: 0.28,
    over: [41, 51, 40],
    turned: [7, 9, 9],
    legs: [
      [
        [-0.93, -0.32, -0.2],
        [0.2, -0.98, -0.06],
      ],
      [
        [-0.9, -0.42, 0.24],
        [0.55, -0.83, 0.1],
      ],
    ],
    arms: [
      [
        [-0.65, -0.35, -0.7],
        [-0.85, 0.1, -0.5],
      ],
      [
        [-0.3, -0.8, 0.55],
        [-0.6, -0.7, 0.45],
      ],
    ],
    feet: [98, 104],
  },
  // The seat drops behind the heels, quicker and quicker.
  {
    t: 0.33,
    over: [45, 54, 35],
    turned: [6, 7, 6],
    legs: [
      [
        [-1, 0.05, -0.2],
        [-0.2, -0.98, -0.08],
      ],
      [
        [-0.97, 0.02, 0.3],
        [0.2, -0.98, 0.12],
      ],
    ],
    arms: [
      [
        [-0.45, -0.35, -0.85],
        [-0.75, 0.05, -0.65],
      ],
      [
        [0.1, -0.85, 0.55],
        [-0.2, -0.85, 0.5],
      ],
    ],
    feet: [82, 92],
  },
  // It hits the ground.
  {
    t: 0.39,
    over: [46, 57, 33],
    turned: [6, 6, 4],
    legs: [
      [
        [-0.9, 0.44, -0.2],
        [-0.72, -0.69, -0.1],
      ],
      [
        [-0.78, 0.6, 0.34],
        [-0.45, -0.88, 0.16],
      ],
    ],
    arms: [
      [
        [-0.35, -0.2, -0.92],
        [-0.65, 0.2, -0.7],
      ],
      [
        [0.3, -0.75, 0.6],
        [0.05, -0.8, 0.6],
      ],
    ],
    feet: [66, 74],
  },
  // The back is thrown down after it, chin to the chest.
  {
    t: 0.46,
    over: [70, 75, 48],
    turned: [5, 4, 2],
    legs: [
      [
        [-0.93, 0.36, -0.2],
        [-0.85, -0.5, -0.12],
      ],
      [
        [-0.8, 0.52, 0.34],
        [-0.6, -0.78, 0.18],
      ],
    ],
    arms: [
      [
        [-0.2, 0.05, -0.97],
        [-0.45, 0.4, -0.8],
      ],
      [
        [0.2, -0.4, 0.88],
        [0.1, -0.35, 0.92],
      ],
    ],
    feet: [70, 66],
  },
  // The back lands, and the knees are thrown up by it.
  {
    t: 0.52,
    over: [88, 92, 72],
    turned: [3, 0, -2],
    legs: [
      [
        [-0.92, 0.36, -0.2],
        [-0.93, -0.34, -0.12],
      ],
      [
        [-0.78, 0.52, 0.36],
        [-0.7, -0.68, 0.18],
      ],
    ],
    arms: [
      [
        [-0.1, 0.15, -0.98],
        [-0.2, 0.45, -0.87],
      ],
      [
        [0.05, -0.15, 0.98],
        [-0.1, 0.05, 0.98],
      ],
    ],
    feet: [74, 60],
  },
  // Then the head, the chest a hand's breadth up again; the arms are still on their way.
  {
    t: 0.58,
    over: [90, 86, 97],
    turned: [2, -2, -8],
    legs: [
      [
        [-0.95, 0.26, -0.2],
        [-0.95, -0.24, -0.14],
      ],
      [
        [-0.83, 0.38, 0.42],
        [-0.78, -0.56, 0.22],
      ],
    ],
    arms: [
      [
        [-0.08, 0.08, -0.99],
        [0.1, 0.28, -0.95],
      ],
      [
        [-0.2, -0.12, 0.97],
        [-0.4, 0.08, 0.9],
      ],
    ],
    feet: [70, 54],
  },
  // They land last, and both legs slide out long.
  {
    t: 0.66,
    over: [90, 91, 90],
    turned: [1, -3, -16],
    legs: [
      [
        [-0.97, 0.14, -0.2],
        [-0.97, -0.13, -0.16],
      ],
      [
        [-0.86, 0.24, 0.48],
        [-0.84, -0.4, 0.24],
      ],
    ],
    arms: [
      [
        [-0.1, -0.06, -0.99],
        [0.3, 0.06, -0.95],
      ],
      [
        [-0.42, -0.12, 0.9],
        [-0.7, -0.02, 0.7],
      ],
    ],
    feet: [62, 46],
  },
  {
    t: 0.75,
    over: [90, 90, 92],
    turned: [0, -3, -22],
    legs: [
      [
        [-0.98, 0.07, -0.2],
        [-0.98, -0.08, -0.17],
      ],
      [
        [-0.87, 0.12, 0.5],
        [-0.87, -0.24, 0.26],
      ],
    ],
    arms: [
      [
        [-0.12, -0.09, -0.99],
        [0.38, -0.03, -0.92],
      ],
      [
        [-0.52, -0.11, 0.85],
        [-0.84, -0.05, 0.52],
      ],
    ],
    feet: [57, 42],
  },
  {
    t: 0.9,
    over: [90, 90, 91],
    turned: [0, -3, -27],
    legs: [
      [
        [-0.98, 0.05, -0.2],
        [-0.98, -0.06, -0.18],
      ],
      [
        [-0.87, 0.07, 0.5],
        [-0.88, -0.17, 0.28],
      ],
    ],
    arms: [
      [
        [-0.14, -0.1, -0.98],
        [0.4, -0.06, -0.91],
      ],
      [
        [-0.56, -0.12, 0.82],
        [-0.88, -0.08, 0.44],
      ],
    ],
    feet: [54, 40],
  },
  {
    t: 1.1,
    over: [90, 90, 91],
    turned: [0, -3, -28],
    legs: [
      [
        [-0.98, 0.05, -0.2],
        [-0.98, -0.06, -0.18],
      ],
      [
        [-0.87, 0.06, 0.5],
        [-0.88, -0.16, 0.28],
      ],
    ],
    arms: [
      [
        [-0.14, -0.1, -0.98],
        [0.4, -0.06, -0.91],
      ],
      [
        [-0.56, -0.12, 0.82],
        [-0.88, -0.08, 0.44],
      ],
    ],
    feet: [54, 40],
  },
];

/**
 * What the ground holds of it, from when on (s): that stays where it is, and the body goes on over it.
 * Once it sits, the ground takes the speed off it, to 1/e in so long (s).
 */
const BACK_ON: readonly (readonly [from: number, on: On])[] = [
  [0, 'left'],
  [0.1, 'right'],
  [0.31, 'both'],
  [0.36, 'seat'],
];
const SKIDS_FOR = 0.1;

/** A joint bears no weight once it is this much above the lowest (model units, to 1/e). */
const RESTS = 0.03;
/**
 * How much of what rests on the ground stays put as the body goes over it; the rest slides back,
 * or the body would lie 0.65 m from where the game has it.
 */
const STAYS = 0.6;
/** Over backwards all of it does: it is to end up away from the one who struck it. */
const STAYS_BACK = 1;
const RAD = Math.PI / 180;
const Y = new Vector3(0, 1, 0);

class FallBuilder extends GaitBuilder {
  fall(
    name: string,
    keys: readonly Key[],
    goesOver: number,
    stays: number,
    on?: readonly (readonly [from: number, on: On])[],
  ): AnimationClip {
    const times = keys.map((k) => k.t);
    const curve = (of: (k: Key) => number) => smoothKeys(times, keys.map(of));
    const three = (of: (k: Key) => readonly number[]) =>
      [0, 1, 2].map((i) => curve((k) => of(k)[i]!));
    const over = three((k) => k.over);
    const turned = three((k) => k.turned);
    const limb = (of: (k: Key) => readonly [Way, Way]) =>
      [0, 1].map((part) => three((k) => of(k)[part]!));
    const legs = [0, 1].map((i) => limb((k) => k.legs[i]!));
    const arms = [0, 1].map((i) => limb((k) => k.arms[i]!));
    const feet = [0, 1].map((i) => curve((k) => k.feet[i]!));

    const ahead = new Vector3(-Math.sin(goesOver), 0, Math.cos(goesOver));
    const side = new Vector3(Math.cos(goesOver), 0, Math.sin(goesOver));
    const axis = Y.clone().cross(ahead);
    const wayAt = (way: ((t: number) => number)[], t: number) =>
      new Vector3()
        .addScaledVector(ahead, way[0]!(t))
        .addScaledVector(Y, way[1]!(t))
        .addScaledVector(side, way[2]!(t))
        .normalize();

    const n = Math.round(times[times.length - 1]! * FPS);
    const at = [...Array(n + 1).keys()].map((f) => f / FPS);
    const quats = this.all.map(() => [] as number[]);
    const moving: Bone[] = [this.hips, ...this.riders];
    const places = moving.map(() => [] as number[]);
    // What the body rests on, and how far it has gone since because that stays where it is.
    const rests = [...this.bones.legs.flat(), ...this.bones.arms.map((names) => names[0])].map(
      (name) => bone(this.model, name),
    );
    const limbs = this.bones.legs.map((names) => names.map((name) => bone(this.model, name)));
    const [left, right] = limbs.map((leg) => leg[2]!) as [Bone, Bone];
    const what = {
      left: [left],
      right: [right],
      both: [left, right],
    };
    let before: Vector3[] | null = null;
    const gone = new Vector3();
    const goes = new Vector3();
    for (const t of at) {
      this.reset();
      const turn = (o: number, w: number) =>
        new Quaternion()
          .setFromAxisAngle(axis, o * RAD)
          .multiply(new Quaternion().setFromAxisAngle(Y, w * RAD));
      const trunk = [0, 1, 2].map((i) => turn(over[i]!(t), turned[i]!(t)));
      const put = (b: Bone, q: Quaternion) => {
        setWorldQuaternion(b, q.clone().multiply(this.neutralWorld.get(b)!));
        b.updateMatrixWorld(true);
      };
      put(this.hips, trunk[0]!);
      this.placeHips(this.restHip);
      const spine = this.bones.spine.map((name) => bone(this.model, name));
      spine.forEach((b, i) => {
        put(b, trunk[0]!.clone().slerp(trunk[1]!, (i + 1) / spine.length));
      });
      put(bone(this.model, this.bones.neck), trunk[1]!.clone().slerp(trunk[2]!, 0.5));
      put(bone(this.model, this.bones.head), trunk[2]!);
      this.bones.legs.forEach((names, i) => {
        const [thigh, shin, foot] = names.map((name) => bone(this.model, name));
        const [upper, lower] = legs[i]!.map((way) => wayAt(way, t));
        this.point(thigh!, shin!, foot!, upper!, lower!, 1);
        // The foot goes on from the shin, more or less bent.
        const bend = new Quaternion().setFromAxisAngle(
          new Vector3().crossVectors(upper!, lower!).normalize(),
          (90 - feet[i]!(t)) * RAD,
        );
        const shinTurn = shin!
          .getWorldQuaternion(new Quaternion())
          .multiply(this.neutralWorld.get(shin!)!.clone().invert());
        put(foot!, bend.multiply(shinTurn));
      });
      this.bones.arms.forEach((names, i) => {
        const [upperArm, foreArm, hand] = names.map((name) => bone(this.model, name));
        const [upper, lower] = arms[i]!.map((way) => wayAt(way, t));
        this.point(upperArm!, foreArm!, hand!, upper!, lower!, -1);
        this.curlFingers(i, 0.5);
      });
      const now = rests.map((b) => b.getWorldPosition(new Vector3()));
      const low = Math.min(...now.map((p) => p.y));
      const held = on?.filter(([from]) => t >= from).at(-1);
      const sits = held?.[1] === 'seat';
      const holds = held && held[1] !== 'seat' ? what[held[1]] : undefined;
      let sum = 0;
      const slid = new Vector3();
      now.forEach((p, i) => {
        const w = !holds ? Math.exp((low - p.y) / RESTS) : holds.includes(rests[i]!) ? 1 : 0;
        sum += w;
        if (before) slid.addScaledVector(p.clone().sub(before[i]!), w);
      });
      if (sits) gone.add(goes.multiplyScalar(Math.exp(-1 / FPS / SKIDS_FOR)));
      else {
        goes.copy(slid.multiplyScalar(-stays / sum).setY(0));
        gone.add(goes);
      }
      before = now;
      this.placeHips(this.restHip.clone().add(gone));
      this.all.forEach((b, i) => quats[i]!.push(...b.quaternion.toArray()));
      moving.forEach((b, i) => places[i]!.push(...b.position.toArray()));
    }
    this.reset();
    return new AnimationClip(name, at[n]!, [
      ...this.all.map((b, i) => new QuaternionKeyframeTrack(`${b.name}.quaternion`, at, quats[i]!)),
      ...moving.map((b, i) => new VectorKeyframeTrack(`${b.name}.position`, at, places[i]!)),
    ]);
  }

  /**
   * Point a limb's two bones their ways, the joint between them bending the only way it can.
   * `bends`: 1 for a knee (the shin goes back), -1 for an elbow (the forearm comes forward).
   */
  private point(
    first: Bone,
    second: Bone,
    end: Bone,
    upper: Vector3,
    lower: Vector3,
    bends: 1 | -1,
  ): void {
    const hinge = new Vector3().crossVectors(upper, lower).multiplyScalar(bends).normalize();
    const places = this.neutralPlaces(first, second, end);
    const aim = (b: Bone, from: Vector3, to: Vector3, way: Vector3) => {
      const was = frame(to.clone().sub(from).normalize(), new Vector3(1, 0, 0));
      const turn = frame(way, hinge).multiply(was.invert());
      setWorldQuaternion(b, turn.multiply(this.neutralWorld.get(b)!));
      b.updateMatrixWorld(true);
    };
    aim(first, places[0]!, places[1]!, upper);
    aim(second, places[1]!, places[2]!, lower);
  }

  private readonly stood = new Map<Bone, Vector3>();
  /** Where bones are in the pose the body stands in. */
  private neutralPlaces(...bones: Bone[]): Vector3[] {
    if (bones.some((b) => !this.stood.has(b))) {
      const now = this.all.map((b) => [b.position.clone(), b.quaternion.clone()] as const);
      this.reset();
      this.model.updateMatrixWorld(true);
      for (const b of this.all) this.stood.set(b, b.getWorldPosition(new Vector3()));
      this.all.forEach((b, i) => {
        b.position.copy(now[i]![0]);
        b.quaternion.copy(now[i]![1]);
      });
      this.model.updateMatrixWorld(true);
    }
    return bones.map((b) => this.stood.get(b)!.clone());
  }
}

/** The turn to a frame whose first axis points `way` and whose second is `hinge`, squared to it. */
function frame(way: Vector3, hinge: Vector3): Quaternion {
  const h = hinge.clone().addScaledVector(way, -hinge.dot(way)).normalize();
  return new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(way, h, new Vector3().crossVectors(way, h)),
  );
}

/** The falls for a model, forwards and back (its pose is put back). */
export function buildFall(
  model: Object3D,
  options: ConstructorParameters<typeof GaitBuilder>[2],
): AnimationClip[] {
  const builder = new FallBuilder(model, QUATERNIUS_GAIT_BONES, options);
  const clips = [
    builder.fall(FALL_CLIP, KEYS, GOES_OVER, STAYS),
    builder.fall(FALL_BACK_CLIP, BACK_KEYS, Math.PI, STAYS_BACK, BACK_ON),
  ];
  builder.dispose();
  return clips;
}
