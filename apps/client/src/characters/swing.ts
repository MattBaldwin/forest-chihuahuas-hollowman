/**
 * Authored attacks (#310, ADR 0071): each swing is a handful of poses over time, built at load on
 * the body's own skeleton. Time is counted in phases, as the sim counts them: 0 to 1 is the
 * wind-up, 1 to 2 the strike (the sim's active ticks), 2 to 3 the recovery, and 3 to 4 a settle
 * back to standing that plays only when nothing follows. The weapon crosses the
 * front of the body during the strike on the same path the sim sweeps, so what is seen is what
 * hits, at any attack speed. Hands and feet are placed in space and the limbs solved to them.
 *
 * Original work of this project (no third-party animation data).
 *
 * Conventions, as in `gait.ts`: forward is +Z, the character's left is +X. Angles here are in
 * degrees: yaw turns to the left, pitch goes up, lean goes forward.
 */
import { type Bone, type Object3D, Quaternion, Vector3 } from 'three';
import {
  bone,
  type FootPose,
  GaitBuilder,
  QUATERNIUS_GAIT_BONES,
  setWorldQuaternion,
  worldTurn,
} from './gait';
import { gripFrame } from './grip';
import { aimBone, solveTwoBone } from './ik';

/** What a key may set. A channel left out of a key runs smoothly past it. */
export interface SwingChannels {
  /** Hips from their standing place (m): to the left, up, forward. */
  hipX: number;
  hipY: number;
  hipZ: number;
  hipYaw: number;
  hipLean: number;
  hipRoll: number;
  /** The chest against the ground, not the hips. */
  chestYaw: number;
  chestLean: number;
  chestRoll: number;
  headYaw: number;
  headLean: number;
  /** The weapon fist: its direction from the body's axis, distance from it, and height (m). */
  handYaw: number;
  handOut: number;
  handUp: number;
  /** Where the weapon points. A pitch over 90 points up and back over the head. */
  tipYaw: number;
  tipPitch: number;
  /** The other fist. */
  offYaw: number;
  offOut: number;
  offUp: number;
  /** Which way the weapon arm's elbow bends: left, up, forward. */
  elbowX: number;
  elbowY: number;
  elbowZ: number;
  /** Feet: ahead of standing, out from the midline, off the ground (m), heel up, turned out. */
  leftZ: number;
  leftX: number;
  leftUp: number;
  leftHeel: number;
  leftOut: number;
  rightZ: number;
  rightX: number;
  rightUp: number;
  rightHeel: number;
  rightOut: number;
}
export type SwingChannel = keyof SwingChannels;
export type SwingKey = { readonly t: number } & Partial<Readonly<SwingChannels>>;

export interface SwingSpec {
  /** Seconds each phase is authored for; the sim's own lengths stretch them. */
  readonly seconds: readonly [windup: number, active: number, recovery: number];
  readonly keys: readonly SwingKey[];
}

/** Ready to fight: knees soft, left foot leading, weapon up. Where every channel starts from. */
export const READY: Readonly<SwingChannels> = {
  hipX: 0,
  hipY: -0.05,
  hipZ: 0,
  hipYaw: -12,
  hipLean: 4,
  hipRoll: 0,
  chestYaw: -16,
  chestLean: 9,
  chestRoll: 0,
  headYaw: 0,
  headLean: 3,
  handYaw: -48,
  handOut: 0.36,
  handUp: 1.08,
  tipYaw: -8,
  tipPitch: 52,
  offYaw: 34,
  offOut: 0.34,
  offUp: 1.16,
  elbowX: -0.5,
  elbowY: -1,
  elbowZ: -0.25,
  leftZ: 0.13,
  leftX: 0.12,
  leftUp: 0,
  leftHeel: 0,
  leftOut: 8,
  rightZ: -0.12,
  rightX: 0.13,
  rightUp: 0,
  rightHeel: 6,
  rightOut: 26,
};

/** The swings, by the name a moveset gives (`AttackMove.motion`). */
export const SWINGS: Readonly<Record<string, SwingSpec>> = {
  /** One hand, right to left: the hips lead, the stick trails, then whips through. */
  forehand: {
    seconds: [0.2, 0.1, 0.3],
    keys: [
      // From standing: the feet start where a standing body has them, and step from there.
      {
        t: 0,
        ...READY,
        leftZ: 0,
        leftX: 0.105,
        rightZ: 0.055,
        rightX: 0.105,
        rightHeel: 0,
        rightOut: 8,
        hipY: -0.02,
        hipYaw: -4,
        chestYaw: -5,
        chestLean: 4,
      },
      { t: 0.36, leftZ: 0, leftX: 0.105, leftUp: 0.055 },
      { t: 0.5, leftUp: 0.065 },
      {
        t: 0.66,
        hipX: -0.045,
        hipY: -0.085,
        hipZ: -0.05,
        hipYaw: -34,
        hipLean: 3,
        hipRoll: 3,
        chestYaw: -62,
        chestLean: 5,
        chestRoll: 5,
        headYaw: -6,
        headLean: 4,
        handYaw: -112,
        handOut: 0.42,
        handUp: 1.4,
        tipYaw: -178,
        tipPitch: 42,
        offYaw: 8,
        offOut: 0.42,
        offUp: 1.26,
        elbowX: -0.8,
        elbowY: -0.75,
        elbowZ: -0.3,
        rightHeel: 6,
        rightOut: 14,
      },
      { t: 0.85, leftZ: 0.25 },
      {
        t: 1,
        hipX: 0.01,
        hipY: -0.09,
        hipZ: 0.05,
        hipYaw: 2,
        chestYaw: -26,
        chestLean: 11,
        headYaw: -4,
        handYaw: -72,
        handOut: 0.53,
        handUp: 1.36,
        tipYaw: -56,
        tipPitch: 6,
        offYaw: 42,
        offOut: 0.36,
        offUp: 1.16,
        leftZ: 0.26,
        leftX: 0.12,
        leftUp: 0,
        rightHeel: 16,
        rightOut: 22,
      },
      {
        t: 1.5,
        hipYaw: 20,
        chestYaw: 10,
        handYaw: -26,
        handOut: 0.6,
        handUp: 1.3,
        tipYaw: -10,
        tipPitch: 0,
        elbowX: -0.6,
        elbowY: -0.9,
        elbowZ: -0.1,
      },
      {
        t: 2,
        hipX: 0.045,
        hipY: -0.095,
        hipZ: 0.07,
        hipYaw: 32,
        hipRoll: -3,
        chestYaw: 40,
        chestLean: 14,
        chestRoll: -5,
        headYaw: 4,
        handYaw: 30,
        handOut: 0.54,
        handUp: 1.22,
        tipYaw: 48,
        tipPitch: -2,
        offYaw: 95,
        offOut: 0.4,
        offUp: 1.02,
        rightHeel: 32,
      },
      {
        t: 2.4,
        hipYaw: 37,
        chestYaw: 58,
        chestLean: 14,
        handYaw: 62,
        handOut: 0.42,
        handUp: 1.2,
        tipYaw: 138,
        tipPitch: 18,
        offYaw: 120,
        offOut: 0.38,
        offUp: 0.98,
        elbowX: -0.3,
        elbowY: -0.6,
        elbowZ: 0.7,
        rightHeel: 36,
        rightUp: 0,
      },
      {
        t: 3,
        hipX: 0.01,
        hipY: -0.05,
        hipZ: 0.04,
        hipYaw: 2,
        hipLean: 4,
        hipRoll: 0,
        chestYaw: 4,
        chestLean: 9,
        chestRoll: 0,
        headYaw: 0,
        headLean: 3,
        handYaw: -20,
        handOut: 0.38,
        handUp: 1.06,
        tipYaw: 24,
        tipPitch: 48,
        offYaw: 45,
        offOut: 0.32,
        offUp: 1.1,
        elbowX: -0.5,
        elbowY: -1,
        elbowZ: -0.1,
        leftZ: 0.26,
        rightZ: 0.055,
        rightHeel: 14,
      },
    ],
  },
  /** Back the other way out of the forehand's follow-through: right foot steps in, arm unfolds. */
  backhand: {
    seconds: [0.15, 0.1, 0.3],
    keys: [
      {
        t: 0,
        ...READY,
        hipX: 0.045,
        hipY: -0.09,
        hipZ: 0.07,
        hipYaw: 37,
        chestYaw: 57,
        chestLean: 14,
        chestRoll: -4,
        headYaw: 4,
        handYaw: 62,
        handOut: 0.42,
        handUp: 1.22,
        tipYaw: 138,
        tipPitch: 20,
        offYaw: 118,
        offOut: 0.38,
        offUp: 0.98,
        elbowX: -0.3,
        elbowY: -0.6,
        elbowZ: 0.7,
        leftZ: 0.26,
        leftX: 0.12,
        rightZ: 0.055,
        rightX: 0.105,
        rightHeel: 34,
        rightOut: 22,
      },
      {
        t: 0.5,
        hipYaw: 40,
        chestYaw: 64,
        chestLean: 12,
        headYaw: 6,
        handYaw: 74,
        handOut: 0.37,
        handUp: 1.32,
        tipYaw: 170,
        tipPitch: 32,
        offYaw: 112,
        offOut: 0.36,
        offUp: 1.04,
        elbowX: -0.35,
        elbowY: -0.35,
        elbowZ: 0.9,
        rightUp: 0.06,
        rightHeel: 14,
      },
      {
        t: 1,
        hipX: 0,
        hipY: -0.1,
        hipZ: 0.11,
        hipYaw: 12,
        chestYaw: 32,
        chestLean: 13,
        headYaw: 2,
        handYaw: 45,
        handOut: 0.53,
        handUp: 1.33,
        tipYaw: 72,
        tipPitch: 6,
        offYaw: 108,
        offOut: 0.36,
        offUp: 1.02,
        elbowX: -0.7,
        elbowY: -0.4,
        elbowZ: 0.5,
        leftHeel: 4,
        rightZ: 0.18,
        rightUp: 0,
        rightHeel: 0,
        rightOut: 20,
      },
      {
        t: 1.5,
        hipYaw: -8,
        chestYaw: -4,
        handYaw: 0,
        handOut: 0.62,
        handUp: 1.28,
        tipYaw: 20,
        tipPitch: 2,
      },
      {
        t: 2,
        hipX: -0.035,
        hipY: -0.095,
        hipZ: 0.13,
        hipYaw: -26,
        hipRoll: 3,
        chestYaw: -36,
        chestLean: 11,
        chestRoll: 5,
        headYaw: -4,
        handYaw: -62,
        handOut: 0.6,
        handUp: 1.24,
        tipYaw: -40,
        tipPitch: 4,
        offYaw: 78,
        offOut: 0.36,
        offUp: 1.08,
        elbowX: -0.7,
        elbowY: -0.7,
        elbowZ: -0.2,
        leftHeel: 26,
      },
      {
        t: 2.4,
        hipYaw: -32,
        chestYaw: -56,
        chestLean: 9,
        handYaw: -98,
        handOut: 0.52,
        handUp: 1.3,
        tipYaw: -128,
        tipPitch: 26,
        offYaw: 58,
        offOut: 0.38,
        offUp: 1.16,
        elbowX: -0.8,
        elbowY: -0.75,
        elbowZ: -0.3,
        leftHeel: 30,
      },
      {
        t: 3,
        hipX: 0,
        hipY: -0.05,
        hipZ: 0.05,
        hipYaw: -10,
        hipRoll: 0,
        chestYaw: -16,
        chestLean: 9,
        chestRoll: 0,
        headYaw: 0,
        handYaw: -52,
        handOut: 0.38,
        handUp: 1.1,
        tipYaw: -10,
        tipPitch: 52,
        offYaw: 36,
        offOut: 0.34,
        offUp: 1.14,
        elbowX: -0.5,
        elbowY: -1,
        elbowZ: -0.25,
        leftZ: 0.26,
        leftHeel: 8,
        rightZ: 0.18,
        rightOut: 20,
      },
    ],
  },
  /** The finisher: up on the toes, everything behind the head, then down through the target. */
  overhead: {
    seconds: [0.25, 0.1, 0.45],
    keys: [
      {
        t: 0,
        ...READY,
        hipX: -0.035,
        hipY: -0.085,
        hipZ: 0.13,
        hipYaw: -32,
        chestYaw: -55,
        chestLean: 9,
        headYaw: -4,
        handYaw: -98,
        handOut: 0.52,
        handUp: 1.31,
        tipYaw: -130,
        tipPitch: 28,
        offYaw: 58,
        offOut: 0.38,
        offUp: 1.16,
        elbowX: -0.8,
        elbowY: -0.75,
        elbowZ: -0.3,
        leftZ: 0.26,
        leftX: 0.12,
        leftHeel: 30,
        rightZ: 0.18,
        rightX: 0.105,
        rightHeel: 0,
        rightOut: 20,
      },
      {
        t: 0.5,
        hipX: -0.01,
        hipY: -0.01,
        hipZ: 0.11,
        hipYaw: -20,
        hipLean: -5,
        chestYaw: -26,
        chestLean: -11,
        headYaw: 0,
        headLean: 4,
        handYaw: -44,
        handOut: 0.17,
        handUp: 1.86,
        tipYaw: -14,
        tipPitch: 138,
        offYaw: 40,
        offOut: 0.42,
        offUp: 1.34,
        elbowX: -0.85,
        elbowY: 0.1,
        elbowZ: 0.55,
        leftUp: 0.1,
        leftHeel: 6,
        rightHeel: 20,
      },
      {
        // A straight blow lands on the sim's first active tick, so it is on its way down by then.
        t: 1,
        hipY: -0.07,
        hipZ: 0.18,
        hipYaw: -5,
        hipLean: 8,
        chestYaw: -8,
        chestLean: 13,
        handYaw: -10,
        handOut: 0.52,
        handUp: 1.68,
        tipYaw: 2,
        tipPitch: 46,
        offYaw: 40,
        offOut: 0.4,
        offUp: 1.24,
        leftZ: 0.5,
        leftUp: 0,
        leftHeel: 0,
        rightHeel: 34,
      },
      {
        t: 1.35,
        hipY: -0.12,
        chestYaw: 2,
        chestLean: 26,
        handYaw: -5,
        handOut: 0.62,
        handUp: 1.42,
        tipYaw: 0,
        tipPitch: 4,
        elbowX: -0.7,
        elbowY: -0.5,
        elbowZ: 0.1,
      },
      {
        t: 2,
        hipX: 0.02,
        hipY: -0.2,
        hipZ: 0.25,
        hipYaw: 6,
        hipLean: 18,
        chestYaw: 10,
        chestLean: 40,
        headLean: 14,
        handYaw: 3,
        handOut: 0.6,
        handUp: 0.98,
        tipYaw: 2,
        tipPitch: -34,
        offYaw: 100,
        offOut: 0.4,
        offUp: 0.92,
        rightHeel: 46,
      },
      {
        t: 2.3,
        hipY: -0.22,
        hipLean: 20,
        chestYaw: 14,
        chestLean: 44,
        headLean: 14,
        handYaw: 12,
        handOut: 0.52,
        handUp: 0.76,
        tipYaw: 12,
        tipPitch: -44,
        offYaw: 118,
        offOut: 0.4,
        offUp: 0.96,
        rightHeel: 48,
        rightUp: 0,
      },
      {
        t: 3,
        hipX: 0,
        hipY: -0.06,
        hipZ: 0.12,
        hipYaw: -4,
        hipLean: 5,
        chestYaw: -6,
        chestLean: 10,
        headLean: 3,
        handYaw: -34,
        handOut: 0.38,
        handUp: 1.02,
        tipYaw: 0,
        tipPitch: 42,
        offYaw: 38,
        offOut: 0.34,
        offUp: 1.12,
        elbowX: -0.5,
        elbowY: -1,
        elbowZ: -0.2,
        leftZ: 0.5,
        rightZ: 0.18,
        rightHeel: 12,
      },
    ],
  },
};

const RAD = Math.PI / 180;
const UP = new Vector3(0, 1, 0);
/** Spacing of the average that softens the keys (s). */
const SOFT = 0.012;
/** How long the settle after a swing takes (s). */
export const SETTLE_SECONDS = 0.55;

/**
 * After the last swing: the feet step back under the body one at a time (a foot that only slid
 * home would skate), the arms come down, the weapon hangs.
 */
function settleKeys(spec: SwingSpec): SwingKey[] {
  const last = (c: SwingChannel) => spec.keys.filter((k) => k[c] !== undefined).at(-1)![c]!;
  return [
    // Up first, then across, and over its spot before it comes down.
    { t: 3.02, leftUp: 0 },
    { t: 3.09, leftZ: last('leftZ'), leftX: last('leftX'), leftOut: last('leftOut') },
    { t: 3.22, leftUp: 0.07 },
    { t: 3.44, leftZ: 0, leftX: 0.105, leftHeel: 0, leftOut: 8 },
    { t: 3.52, leftUp: 0 },
    { t: 3.44, rightUp: 0 },
    { t: 3.5, rightZ: last('rightZ'), rightX: last('rightX'), rightOut: last('rightOut') },
    { t: 3.62, rightUp: 0.05 },
    { t: 3.78, rightZ: 0.055, rightX: 0.105, rightHeel: 0, rightOut: 8 },
    { t: 3.86, rightUp: 0 },
    {
      t: 4,
      hipX: 0,
      hipY: 0,
      hipZ: 0,
      hipYaw: 0,
      hipLean: 0,
      hipRoll: 0,
      chestYaw: 0,
      chestLean: 2,
      chestRoll: 0,
      headYaw: 0,
      headLean: 0,
      handYaw: -78,
      handOut: 0.29,
      handUp: 0.86,
      tipYaw: -6,
      tipPitch: -18,
      offYaw: 80,
      offOut: 0.28,
      offUp: 0.86,
      elbowX: -0.5,
      elbowY: -1,
      elbowZ: -0.3,
      leftZ: 0,
      leftX: 0.105,
      leftUp: 0,
      leftHeel: 0,
      leftOut: 8,
      rightZ: 0.055,
      rightX: 0.105,
      rightUp: 0,
      rightHeel: 0,
      rightOut: 8,
    },
  ];
}

/** Phase (0..4) to authored seconds. */
export function phaseSeconds(spec: SwingSpec, t: number): number {
  const [w, a, r] = spec.seconds;
  if (t <= 1) return t * w;
  if (t <= 2) return w + (t - 1) * a;
  return t <= 3 ? w + a + (t - 2) * r : w + a + r + (t - 3) * SETTLE_SECONDS;
}

/** Authored seconds to phase. */
export function secondsPhase(spec: SwingSpec, s: number): number {
  const [w, a, r] = spec.seconds;
  if (s <= w) return s / w;
  if (s <= w + a) return 1 + (s - w) / a;
  return s <= w + a + r ? 2 + (s - w - a) / r : 3 + (s - w - a - r) / SETTLE_SECONDS;
}

/**
 * A smooth curve through keys that never overshoots them (monotone cubic, Fritsch-Carlson), so a
 * hold stays held and a peak is where it was put. Starts and ends at rest.
 */
export function smoothKeys(times: readonly number[], values: readonly number[]) {
  const n = times.length;
  const slope: number[] = [];
  for (let i = 0; i + 1 < n; i++)
    slope.push((values[i + 1]! - values[i]!) / (times[i + 1]! - times[i]!));
  const m = values.map((_, i) => {
    if (i === 0 || i === n - 1) return 0;
    const a = slope[i - 1]!;
    const b = slope[i]!;
    if (a * b <= 0) return 0;
    const h0 = times[i]! - times[i - 1]!;
    const h1 = times[i + 1]! - times[i]!;
    const w1 = 2 * h1 + h0;
    const w2 = h1 + 2 * h0;
    return (w1 + w2) / (w1 / a + w2 / b);
  });
  return (t: number): number => {
    if (t <= times[0]!) return values[0]!;
    if (t >= times[n - 1]!) return values[n - 1]!;
    let i = 0;
    while (t > times[i + 1]!) i++;
    const h = times[i + 1]! - times[i]!;
    const u = (t - times[i]!) / h;
    const u2 = u * u;
    const u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * values[i]! +
      (u3 - 2 * u2 + u) * h * m[i]! +
      (3 * u2 - 2 * u3) * values[i + 1]! +
      (u3 - u2) * h * m[i + 1]!
    );
  };
}

/** Every channel of a swing as a curve over its authored seconds. */
export function swingCurves(spec: SwingSpec): (seconds: number) => SwingChannels {
  const all = [...spec.keys, ...settleKeys(spec)].sort((a, b) => a.t - b.t);
  const curves = (Object.keys(READY) as SwingChannel[]).map((c) => {
    const keys = all.filter((k) => k[c] !== undefined);
    return [
      c,
      smoothKeys(
        keys.map((k) => phaseSeconds(spec, k.t)),
        keys.map((k) => k[c]!),
      ),
    ] as const;
  });
  // Muscles take a moment to pull: every curve is averaged over a frame or so either side.
  const soft = (f: (t: number) => number, s: number) =>
    (f(s - 2 * SOFT) + 2 * f(s - SOFT) + 3 * f(s) + 2 * f(s + SOFT) + f(s + 2 * SOFT)) / 9;
  return (s) =>
    Object.fromEntries(curves.map(([c, f]) => [c, soft(f, s)])) as unknown as SwingChannels;
}

/** A swing baked to poses on one skeleton, evenly spaced in its authored time. */
export interface SwingClip {
  readonly name: string;
  readonly spec: SwingSpec;
  readonly seconds: number;
  /** Poses, first to last (`frames` of them). */
  readonly frames: number;
  /** Bones it drives, as named in the scene; quaternions per frame, then per bone. */
  readonly bones: readonly string[];
  readonly quats: Float32Array;
  /** Bones it moves (the hips and what rides on them); positions per frame, then per bone. */
  readonly moved: readonly string[];
  readonly positions: Float32Array;
}

const FRAMES_PER_SECOND = 90;
/** The most a fist turns the weapon out of line with the forearm's own grip (radians). */
const WRIST_LIMIT = 55 * RAD;

export class SwingBuilder extends GaitBuilder {
  buildSwing(name: string, spec: SwingSpec): SwingClip {
    const seconds = phaseSeconds(spec, 4);
    const frames = Math.ceil(seconds * FRAMES_PER_SECOND) + 1;
    const at = swingCurves(spec);
    const movers = [this.hips, ...this.riders];
    const quats = new Float32Array(frames * this.all.length * 4);
    const positions = new Float32Array(frames * movers.length * 3);
    const arms: WeaponArm[] = [];
    for (let f = 0; f < frames; f++) {
      const arm = this.poseSwing(at((f / (frames - 1)) * seconds));
      if (arm) arms.push(arm);
      this.all.forEach((b, i) => b.quaternion.toArray(quats, (f * this.all.length + i) * 4));
      movers.forEach((b, i) => b.position.toArray(positions, (f * movers.length + i) * 3));
    }
    if (arms.length) {
      const lowerAt = this.all.indexOf(arms[0]!.lower);
      const handAt = this.all.indexOf(arms[0]!.hand);
      const lower = new Quaternion();
      const hand = new Quaternion();
      const path = rollPath(arms);
      path.forEach((roll, f) => {
        finishArm(arms[f]!, roll, lower, hand);
        lower.toArray(quats, (f * this.all.length + lowerAt) * 4);
        hand.toArray(quats, (f * this.all.length + handAt) * 4);
      });
    }
    this.reset();
    return {
      name,
      spec,
      seconds,
      frames,
      bones: this.all.map((b) => b.name),
      quats,
      moved: movers.map((b) => b.name),
      positions,
    };
  }

  /** Pose the model for one moment of a swing. */
  private poseSwing(c: SwingChannels): WeaponArm | null {
    this.reset();
    const k = this.legLength / 0.86;
    const names = this.bones;
    const turn = (b: Bone, yaw: number, roll: number, lean: number) => {
      setWorldQuaternion(
        b,
        worldTurn(yaw * RAD, roll * RAD, lean * RAD).multiply(this.neutralWorld.get(b)!.clone()),
      );
      b.updateMatrixWorld(true);
    };
    turn(this.hips, c.hipYaw, c.hipRoll, c.hipLean);
    this.placeHips(
      this.restHip.clone().add(new Vector3(c.hipX, c.hipY, c.hipZ).multiplyScalar(k / this.scale)),
    );
    const spine = names.spine.map((n) => bone(this.model, n));
    spine.forEach((b, i) => {
      const u = (i + 1) / spine.length;
      const mix = (a: number, z: number) => a + (z - a) * u;
      turn(b, mix(c.hipYaw, c.chestYaw), mix(c.hipRoll, c.chestRoll), mix(c.hipLean, c.chestLean));
    });
    const chestLeft = c.chestYaw - c.headYaw;
    turn(
      bone(this.model, names.neck),
      c.headYaw + chestLeft * 0.45,
      0,
      (c.chestLean + c.headLean) / 2,
    );
    turn(bone(this.model, names.head), c.headYaw + chestLeft * 0.12, 0, c.headLean);

    // The feet first: they stand on the ground whatever the body does.
    const foot = (i: 0 | 1, z: number, x: number, up: number, heel: number, out: number) => {
      const L = this.legs[i]!;
      const side = i === 0 ? 1 : -1;
      const flat = new Vector3(
        (side * x * k) / this.scale,
        L.restAnkle.y,
        L.restAnkle.z + (z * k) / this.scale,
      );
      const yaw = side * out * RAD;
      const pose: FootPose = {
        ankle: this.pivoted(flat, L.ball, -heel * RAD, yaw),
        pitch: -heel * RAD,
        planted: up === 0,
        pole: new Vector3(Math.sin(yaw * 0.8 + c.hipYaw * 0.25 * RAD), 0, 1),
      };
      pose.ankle.y += (up * k) / this.scale;
      this.solveLeg(L, pose, side, 0, out * RAD);
    };
    foot(0, c.leftZ, c.leftX, c.leftUp, c.leftHeel, c.leftOut);
    foot(1, c.rightZ, c.rightX, c.rightUp, c.rightHeel, c.rightOut);

    // Fists turn about the body's axis, which travels with the hips.
    const axis = this.hips.getWorldPosition(new Vector3());
    const fist = (yaw: number, out: number, up: number) =>
      new Vector3(
        axis.x + (Math.sin(yaw * RAD) * out) / this.scale,
        (up * k) / this.scale + (c.hipY * 0.5 * k) / this.scale,
        axis.z + (Math.cos(yaw * RAD) * out) / this.scale,
      );
    const p = c.tipPitch * RAD;
    const y = c.tipYaw * RAD;
    const tip = new Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p));
    this.curlFingers(1, 2.1);
    this.curlFingers(0, 1.9);
    // The other elbow hangs back and out with the chest, never in line with the reach (where a
    // two-bone solve has no answer and the arm would flip).
    const back = new Vector3(0.45, -0.3, -1).applyAxisAngle(UP, c.chestYaw * 0.5 * RAD);
    this.arm(0, fist(c.offYaw, c.offOut, c.offUp), back, null);
    return this.arm(
      1,
      fist(c.handYaw, c.handOut, c.handUp),
      new Vector3(c.elbowX, c.elbowY, c.elbowZ),
      tip,
    );
  }

  /** Reach a hand to `target`; for the weapon hand, what is left to choose to point it at `tip`. */
  private arm(side: 0 | 1, target: Vector3, pole: Vector3, tip: Vector3 | null): WeaponArm | null {
    const [upperName, lowerName, handName] = this.bones.arms[side]!;
    const [upper, lower, hand] = [upperName, lowerName, handName].map((n) =>
      bone(this.model, n),
    ) as [Bone, Bone, Bone];
    const at = (b: Object3D) => b.getWorldPosition(new Vector3());
    // The collarbone goes a little of the way: it is what makes a long reach look like one.
    const collar = this.bones.shoulders?.[side];
    if (collar) {
      const b = bone(this.model, collar);
      const from = at(b);
      const was = at(upper);
      const want = target
        .clone()
        .sub(from)
        .normalize()
        .multiplyScalar(was.distanceTo(from))
        .add(from);
      aimBone(b, from, was, was.clone().lerp(want, 0.16));
    }
    const shoulder = at(upper);
    const elbow = at(lower);
    const wrist = at(hand);
    const elbowTo = new Vector3();
    const wristTo = new Vector3();
    const l1 = shoulder.distanceTo(elbow);
    const l2 = elbow.distanceTo(wrist);
    target = softReach(shoulder, target, l1 + l2);
    solveTwoBone(shoulder, l1, l2, target, pole.normalize(), elbowTo, wristTo);
    aimBone(upper, shoulder, elbow, elbowTo);
    aimBone(lower, at(lower), at(hand), wristTo);
    const grip = tip ? gripFrame(this.model) : null;
    if (!tip || !grip || !lower.parent) return null;
    const lowerWorld = lower.getWorldQuaternion(new Quaternion());
    return {
      lower,
      hand,
      upperWorld: lower.parent.getWorldQuaternion(new Quaternion()),
      lowerWorld,
      handLocal: hand.quaternion.clone(),
      forearm: at(hand).sub(at(lower)).normalize(),
      weapon: grip.axis.clone().applyQuaternion(lowerWorld.clone().multiply(hand.quaternion)),
      aim: tip,
    };
  }
}

/**
 * A target too far away locks the elbow straight, and an elbow that locks or unlocks snaps (its
 * speed has no limit there). So the last part of the reach is eased: closer and closer to
 * straight, never there.
 */
function softReach(from: Vector3, target: Vector3, length: number): Vector3 {
  const free = length * 0.8;
  const rest = length * 0.17;
  const d = from.distanceTo(target);
  if (d <= free) return target;
  const reach = free + rest * (1 - Math.exp((free - d) / rest));
  return target
    .clone()
    .sub(from)
    .multiplyScalar(reach / d)
    .add(from);
}

/** The weapon arm at one moment, reaching but with the forearm's roll still to choose. */
interface WeaponArm {
  readonly lower: Bone;
  readonly hand: Bone;
  readonly upperWorld: Quaternion;
  readonly lowerWorld: Quaternion;
  readonly handLocal: Quaternion;
  /** Elbow to wrist; where the weapon points with no roll; where it should point (unit, world). */
  readonly forearm: Vector3;
  readonly weapon: Vector3;
  readonly aim: Vector3;
}

/** How far a forearm rolls from its rest pose (degrees), and the grid the roll is searched on. */
const ROLL = { min: -60, max: 210, step: 5, perFrame: 4, stiffness: 14 } as const;

/**
 * The forearm's roll over a whole swing (radians per frame). A forearm that rolled to the best
 * angle for each moment alone would spin round in a frame whenever the weapon passes the line of
 * the arm, where every roll is as good as the next. So the swing is solved as one: the path with
 * the least wrist bend and the least roll speed together, inside what a forearm can do.
 */
function rollPath(arms: readonly WeaponArm[]): number[] {
  const n = Math.round((ROLL.max - ROLL.min) / ROLL.step) + 1;
  const angle = (i: number) => (ROLL.min + i * ROLL.step) * RAD;
  const v = new Vector3();
  const cost = (a: WeaponArm, i: number) =>
    v.copy(a.weapon).applyAxisAngle(a.forearm, angle(i)).angleTo(a.aim) ** 2;
  let best = Array.from({ length: n }, (_, i) => cost(arms[0]!, i));
  const from: number[][] = [];
  for (const a of arms.slice(1)) {
    const back: number[] = [];
    best = best.map((_, i) => {
      let least = Number.POSITIVE_INFINITY;
      for (let d = -ROLL.perFrame; d <= ROLL.perFrame; d++) {
        const was = best[i + d];
        if (was === undefined) continue;
        const c = was + ROLL.stiffness * (d * ROLL.step * RAD) ** 2;
        if (c < least) {
          least = c;
          back[i] = i + d;
        }
      }
      return least + cost(a, i);
    });
    from.push(back);
  }
  let i = best.indexOf(Math.min(...best));
  let path = [angle(i)];
  for (const back of from.reverse()) path.push(angle((i = back[i]!)));
  path.reverse();
  // Off the grid: a few passes of a small kernel.
  for (let k = 0; k < 10; k++)
    path = path.map((p, f) => ((path[f - 1] ?? p) + 2 * p + (path[f + 1] ?? p)) / 4);
  return path;
}

/** Roll the forearm, share the roll with the hand, and bend the wrist to point the weapon. */
function finishArm(a: WeaponArm, roll: number, lower: Quaternion, hand: Quaternion): void {
  const half = new Quaternion().setFromAxisAngle(a.forearm, roll / 2);
  const lowerWorld = half.clone().multiply(a.lowerWorld);
  const carried = half.multiply(half).multiply(a.lowerWorld).multiply(a.handLocal);
  const weapon = a.weapon.clone().applyAxisAngle(a.forearm, roll);
  const bend = new Quaternion().setFromUnitVectors(weapon, a.aim);
  const angle = weapon.angleTo(a.aim);
  if (angle > WRIST_LIMIT) bend.slerp(new Quaternion(), 1 - WRIST_LIMIT / angle);
  lower.copy(a.upperWorld).invert().multiply(lowerWorld);
  hand.copy(lowerWorld).invert().multiply(bend.multiply(carried));
}

/** Every authored swing, baked onto one body's skeleton. */
export function buildSwings(
  model: Object3D,
  options: ConstructorParameters<typeof GaitBuilder>[2],
): Readonly<Record<string, SwingClip>> {
  const builder = new SwingBuilder(model, QUATERNIUS_GAIT_BONES, options);
  const out = Object.fromEntries(
    Object.entries(SWINGS).map(([name, spec]) => [name, builder.buildSwing(name, spec)]),
  );
  builder.dispose();
  return out;
}
