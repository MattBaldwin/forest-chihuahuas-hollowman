/**
 * Authored attacks (#310, ADR 0073): each swing is a handful of poses over time, built at load on
 * the body's own skeleton. Time is counted in phases, as the sim counts them: 0 to 1 is the
 * wind-up, 1 to 2 the follow-through (the sim's active ticks), 2 to 3 the recovery, and 3 to 4 a
 * settle back to standing that plays only when nothing follows. The sim lands a blow on what is in
 * front at 1 exactly, on its first active tick, so that is where the weapon touches: the fast part
 * of the strike comes before it. Each swing is authored twice, for a target close by and for one
 * at the edge of reach (`far`, a lunge), and played as the blend that touches at the target's
 * distance (`contact.ts`). Hands and feet are placed in space and the limbs solved to them.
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
  footRotation,
  GaitBuilder,
  QUATERNIUS_GAIT_BONES,
  setWorldQuaternion,
  worldTurn,
} from './gait';
import type { WeaponPose } from './contact';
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
type Channels = Partial<Readonly<SwingChannels>>;
/** `far`: what is different in the lunge. */
export type SwingKey = { readonly t: number; readonly far?: Channels } & Channels;

export interface SwingSpec {
  /** Seconds each phase is authored for; the sim's own lengths stretch them. */
  readonly seconds: readonly [windup: number, active: number, recovery: number];
  readonly keys: readonly SwingKey[];
}

/** Ready to fight: knees soft, left foot leading, weapon up. Where every channel starts from. */
export const READY: Readonly<SwingChannels> = {
  hipX: 0,
  hipY: -0.03,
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
  /** One hand, right to left: a step in, the hips lead, the stick trails, then whips through. */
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
        hipY: -0.008,
        hipYaw: -4,
        chestYaw: -5,
        chestLean: 3,
      },
      { t: 0.15, leftUp: 0.035, far: { leftUp: 0.045 } },
      { t: 0.34, leftZ: 0, leftX: 0.105, leftUp: 0.065, far: { leftZ: 0.01, leftUp: 0.08 } },
      {
        t: 0.45,
        hipX: -0.05,
        hipY: -0.01,
        hipZ: -0.04,
        hipYaw: -36,
        hipLean: -2,
        hipRoll: 3,
        chestYaw: -70,
        chestLean: 1,
        chestRoll: 6,
        headYaw: -4,
        headLean: 3,
        handYaw: -110,
        handOut: 0.47,
        handUp: 1.38,
        tipYaw: -146,
        tipPitch: 38,
        offYaw: 2,
        offOut: 0.48,
        offUp: 1.32,
        elbowX: -0.8,
        elbowY: -0.75,
        elbowZ: -0.3,
        leftUp: 0.07,
        rightHeel: 3,
        rightOut: 16,
        far: { hipZ: 0.06, hipY: -0.05, leftUp: 0.1 },
      },
      {
        t: 0.74,
        hipYaw: -8,
        chestYaw: -46,
        handYaw: -80,
        handOut: 0.45,
        handUp: 1.35,
        tipYaw: -112,
        tipPitch: 22,
        offYaw: 34,
        offOut: 0.46,
        far: { chestYaw: -40, handYaw: -76, handOut: 0.54, tipYaw: -106 },
      },
      { t: 0.86, leftZ: 0.26, leftUp: 0.015, far: { leftZ: 0.7, leftUp: 0.02 } },
      {
        // Contact.
        t: 1,
        hipX: 0.03,
        hipY: -0.02,
        hipZ: -0.02,
        hipYaw: 16,
        hipLean: 2,
        chestYaw: -10,
        chestLean: 7,
        headYaw: -2,
        // Up close the fist leads and the stick trails into them.
        handYaw: -14,
        handOut: 0.33,
        handUp: 1.24,
        tipYaw: -40,
        tipPitch: 4,
        offYaw: 74,
        offOut: 0.42,
        offUp: 1.14,
        elbowX: -0.7,
        elbowY: -0.85,
        elbowZ: -0.15,
        leftZ: 0.28,
        leftX: 0.12,
        leftUp: 0,
        rightHeel: 20,
        rightOut: 22,
        far: {
          hipY: -0.13,
          hipZ: 0.44,
          hipYaw: 20,
          hipLean: 8,
          chestYaw: 14,
          chestLean: 20,
          handYaw: -12,
          handOut: 0.74,
          handUp: 1.3,
          tipYaw: 6,
          tipPitch: 0,
          offYaw: 118,
          leftZ: 0.74,
          rightHeel: 48,
        },
      },
      {
        t: 1.5,
        hipYaw: 28,
        chestYaw: 24,
        handYaw: 6,
        handOut: 0.5,
        handUp: 1.21,
        tipYaw: 26,
        tipPitch: 1,
        offYaw: 112,
        elbowX: -0.5,
        elbowY: -0.9,
        elbowZ: 0.1,
        far: { chestYaw: 38, handYaw: 18, handOut: 0.64, tipYaw: 62, offYaw: 130 },
      },
      {
        t: 2,
        hipX: 0.045,
        hipY: -0.03,
        hipZ: 0.07,
        hipYaw: 36,
        hipRoll: -3,
        chestYaw: 52,
        chestLean: 11,
        chestRoll: -6,
        headYaw: 4,
        handYaw: 46,
        handOut: 0.46,
        handUp: 1.18,
        tipYaw: 104,
        tipPitch: 8,
        offYaw: 134,
        offOut: 0.44,
        offUp: 0.98,
        rightHeel: 32,
        far: { hipY: -0.15, hipZ: 0.42, chestLean: 16, handOut: 0.52, rightHeel: 50 },
      },
      {
        t: 2.4,
        hipY: 0,
        hipYaw: 38,
        chestYaw: 60,
        chestLean: 10,
        handYaw: 64,
        handOut: 0.42,
        handUp: 1.2,
        tipYaw: 142,
        tipPitch: 20,
        offYaw: 138,
        offOut: 0.42,
        offUp: 0.96,
        elbowX: -0.3,
        elbowY: -0.6,
        elbowZ: 0.7,
        rightHeel: 34,
        rightUp: 0,
        far: { hipZ: 0.36, chestLean: 13, rightHeel: 46 },
      },
      {
        t: 3,
        hipX: 0.01,
        hipY: -0.035,
        hipZ: 0.05,
        hipYaw: 2,
        hipLean: 3,
        hipRoll: 0,
        chestYaw: 4,
        chestLean: 6,
        chestRoll: 0,
        headYaw: 0,
        headLean: 2,
        handYaw: -24,
        handOut: 0.36,
        handUp: 1.04,
        tipYaw: 20,
        tipPitch: 44,
        offYaw: 50,
        offOut: 0.32,
        offUp: 1.08,
        elbowX: -0.5,
        elbowY: -1,
        elbowZ: -0.1,
        leftZ: 0.28,
        rightZ: 0.055,
        rightHeel: 12,
        far: { hipZ: 0.24, hipY: -0.11, leftZ: 0.74, rightHeel: 36 },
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
        hipY: -0.03,
        hipZ: 0.07,
        hipYaw: 38,
        chestYaw: 60,
        chestLean: 10,
        chestRoll: -5,
        headYaw: 4,
        handYaw: 64,
        handOut: 0.42,
        handUp: 1.21,
        tipYaw: 142,
        tipPitch: 21,
        offYaw: 138,
        offOut: 0.42,
        offUp: 0.96,
        elbowX: -0.3,
        elbowY: -0.6,
        elbowZ: 0.7,
        leftZ: 0.28,
        leftX: 0.12,
        rightZ: 0.055,
        rightX: 0.105,
        rightHeel: 34,
        rightOut: 22,
        far: { hipY: -0.14, hipZ: 0.36, chestLean: 13, leftZ: 0.74, rightHeel: 46 },
      },
      {
        t: 0.38,
        hipYaw: 42,
        chestYaw: 70,
        chestLean: 7,
        headYaw: 6,
        handYaw: 78,
        handOut: 0.37,
        handUp: 1.33,
        tipYaw: 172,
        tipPitch: 36,
        offYaw: 132,
        offOut: 0.4,
        offUp: 1.02,
        elbowX: -0.35,
        elbowY: -0.35,
        elbowZ: 0.9,
        rightUp: 0.055,
        rightHeel: 16,
      },
      {
        t: 0.72,
        hipYaw: 20,
        chestYaw: 48,
        handYaw: 64,
        handOut: 0.44,
        handUp: 1.31,
        tipYaw: 108,
        tipPitch: 17,
        offYaw: 112,
        elbowX: -0.5,
        elbowY: -0.4,
        elbowZ: 0.75,
        far: { chestYaw: 38, handYaw: 50, handOut: 0.52, tipYaw: 92 },
      },
      { t: 0.86, rightZ: 0.2, rightUp: 0.01, far: { rightZ: 0.36 } },
      {
        // Contact.
        t: 1,
        hipX: 0,
        hipY: -0.02,
        hipZ: 0.01,
        hipYaw: -4,
        chestYaw: 28,
        chestLean: 8,
        headYaw: 2,
        handYaw: -2,
        handOut: 0.33,
        handUp: 1.25,
        tipYaw: 42,
        tipPitch: 4,
        offYaw: 86,
        offOut: 0.4,
        offUp: 1.06,
        elbowX: -0.75,
        elbowY: -0.45,
        elbowZ: 0.4,
        leftHeel: 4,
        rightZ: 0.21,
        rightUp: 0,
        rightHeel: 2,
        rightOut: 20,
        far: {
          hipY: -0.11,
          hipZ: 0.5,
          chestYaw: -10,
          chestLean: 20,
          handYaw: 4,
          handOut: 0.74,
          handUp: 1.32,
          tipYaw: -8,
          tipPitch: 0,
          offYaw: 66,
          rightZ: 0.38,
        },
      },
      {
        t: 1.5,
        hipYaw: -18,
        chestYaw: -20,
        handYaw: -16,
        handOut: 0.54,
        handUp: 1.26,
        tipYaw: -16,
        tipPitch: 4,
        offYaw: 52,
        offOut: 0.44,
        offUp: 1.18,
        far: { chestYaw: -30, handYaw: -24, handOut: 0.66, tipYaw: -44 },
      },
      {
        t: 2,
        hipX: -0.035,
        hipY: -0.03,
        hipZ: 0.11,
        hipYaw: -30,
        hipRoll: 3,
        chestYaw: -46,
        chestLean: 7,
        chestRoll: 5,
        headYaw: -4,
        handYaw: -66,
        handOut: 0.57,
        handUp: 1.27,
        tipYaw: -78,
        tipPitch: 12,
        offYaw: 26,
        offOut: 0.48,
        offUp: 1.26,
        elbowX: -0.7,
        elbowY: -0.7,
        elbowZ: -0.2,
        leftHeel: 24,
        far: { hipY: -0.13, hipZ: 0.46, chestLean: 13 },
      },
      {
        t: 2.4,
        hipY: 0,
        hipYaw: -34,
        chestYaw: -60,
        chestLean: 4,
        handYaw: -98,
        handOut: 0.51,
        handUp: 1.34,
        tipYaw: -132,
        tipPitch: 30,
        offYaw: 14,
        offOut: 0.48,
        offUp: 1.3,
        elbowX: -0.8,
        elbowY: -0.75,
        elbowZ: -0.3,
        leftHeel: 28,
        far: { hipZ: 0.4, chestLean: 8 },
      },
      {
        t: 3,
        hipX: 0,
        hipY: -0.035,
        hipZ: 0.07,
        hipYaw: -8,
        hipRoll: 0,
        chestYaw: -12,
        chestLean: 6,
        chestRoll: 0,
        headYaw: 0,
        handYaw: -54,
        handOut: 0.36,
        handUp: 1.08,
        tipYaw: -10,
        tipPitch: 48,
        offYaw: 40,
        offOut: 0.34,
        offUp: 1.12,
        elbowX: -0.5,
        elbowY: -1,
        elbowZ: -0.25,
        leftZ: 0.28,
        leftHeel: 6,
        rightZ: 0.21,
        rightOut: 20,
        far: { hipZ: 0.42, hipY: -0.06, leftZ: 0.74, rightZ: 0.38 },
      },
    ],
  },
  /** The finisher: one rise out of the backhand, up on the toes, then down through the target. */
  overhead: {
    seconds: [0.25, 0.1, 0.35],
    keys: [
      {
        t: 0,
        ...READY,
        hipX: -0.035,
        hipY: -0.03,
        hipZ: 0.11,
        hipYaw: -34,
        chestYaw: -60,
        chestLean: 4,
        headYaw: -4,
        handYaw: -98,
        handOut: 0.51,
        handUp: 1.35,
        tipYaw: -132,
        tipPitch: 32,
        offYaw: 14,
        offOut: 0.48,
        offUp: 1.3,
        elbowX: -0.8,
        elbowY: -0.75,
        elbowZ: -0.3,
        leftZ: 0.28,
        leftX: 0.12,
        leftHeel: 28,
        rightZ: 0.21,
        rightX: 0.105,
        rightHeel: 0,
        rightOut: 20,
        far: { hipY: -0.13, hipZ: 0.4, leftZ: 0.74, rightZ: 0.38 },
      },
      // The rise takes the whole wind-up: past the hip, past the shoulder, then over.
      { t: 0.24, handYaw: -76, handOut: 0.35, handUp: 1.56, tipYaw: -96, tipPitch: 74 },
      // The foot stays down through the rise and steps in with the drop.
      { t: 0.3, leftZ: 0.28, leftUp: 0, far: { leftZ: 0.74 } },
      // Nothing peaks together, so nothing hangs: the body turns first, the fist, then the stick.
      { t: 0.42, hipY: 0.05, hipLean: -5, chestLean: -12, chestYaw: -26, hipYaw: -20 },
      {
        t: 0.5,
        hipX: -0.01,
        hipZ: 0.12,
        headYaw: 0,
        headLean: 4,
        handYaw: -46,
        handOut: 0.17,
        handUp: 1.85,
        offYaw: 30,
        offOut: 0.48,
        offUp: 1.44,
        elbowX: -0.85,
        elbowY: 0.1,
        elbowZ: 0.55,
        leftUp: 0.03,
        leftHeel: 30,
        rightHeel: 22,
        far: { hipZ: 0.42 },
      },
      { t: 0.6, tipYaw: -10, tipPitch: 142 },
      { t: 0.66, leftUp: 0.085, leftHeel: 8 },
      {
        t: 0.82,
        hipLean: 6,
        chestLean: 6,
        chestYaw: -10,
        handYaw: -26,
        handOut: 0.34,
        handUp: 1.76,
        tipYaw: 6,
        tipPitch: 84,
        offYaw: 54,
        offUp: 1.24,
        elbowX: -0.8,
        elbowY: -0.2,
        elbowZ: 0.35,
        leftUp: 0.03,
        leftZ: 0.46,
        far: { handOut: 0.48, leftZ: 0.84 },
      },
      {
        // Contact.
        t: 1,
        hipY: -0.05,
        hipZ: 0.06,
        hipYaw: -2,
        hipLean: 6,
        chestYaw: -6,
        chestLean: 12,
        handYaw: -52,
        handOut: 0.3,
        handUp: 1.42,
        tipYaw: 26,
        tipPitch: 34,
        offYaw: 92,
        offOut: 0.42,
        offUp: 1.1,
        elbowX: -0.7,
        elbowY: -0.5,
        elbowZ: 0.15,
        leftZ: 0.48,
        leftUp: 0,
        leftHeel: 0,
        rightHeel: 32,
        far: {
          hipY: -0.17,
          hipZ: 0.56,
          hipLean: 10,
          chestYaw: 14,
          chestLean: 26,
          handYaw: -10,
          handOut: 0.7,
          handUp: 1.5,
          tipYaw: 6,
          tipPitch: 10,
          leftZ: 0.88,
          rightHeel: 44,
        },
      },
      {
        t: 1.5,
        hipY: -0.13,
        hipLean: 14,
        chestYaw: 8,
        chestLean: 28,
        headLean: 10,
        handYaw: -8,
        handOut: 0.5,
        handUp: 1.18,
        tipYaw: 12,
        tipPitch: -22,
        offYaw: 116,
        offUp: 0.98,
        far: { hipY: -0.2, chestLean: 34, handOut: 0.66 },
      },
      {
        t: 2,
        hipX: 0.02,
        hipY: -0.15,
        hipZ: 0.22,
        hipYaw: 8,
        hipLean: 16,
        chestYaw: 14,
        chestLean: 33,
        headLean: 12,
        handYaw: 8,
        handOut: 0.5,
        handUp: 0.94,
        tipYaw: 16,
        tipPitch: -44,
        offYaw: 126,
        offOut: 0.42,
        offUp: 0.94,
        rightHeel: 42,
        far: { hipY: -0.2, hipZ: 0.58, chestLean: 37 },
      },
      {
        t: 2.12,
        hipY: -0.13,
        chestYaw: 16,
        chestLean: 32,
        handYaw: 14,
        handOut: 0.46,
        handUp: 0.86,
        tipYaw: 20,
        tipPitch: -48,
        offYaw: 126,
        offUp: 0.96,
        rightHeel: 40,
        rightUp: 0,
        far: { hipY: -0.19, hipZ: 0.54 },
      },
      {
        t: 3,
        hipX: 0,
        hipY: -0.045,
        hipZ: 0.16,
        hipYaw: -2,
        hipLean: 4,
        chestYaw: -2,
        chestLean: 8,
        headLean: 3,
        handYaw: -36,
        handOut: 0.36,
        handUp: 1,
        tipYaw: 0,
        tipPitch: 30,
        offYaw: 44,
        offOut: 0.33,
        offUp: 1.08,
        elbowX: -0.5,
        elbowY: -1,
        elbowZ: -0.2,
        leftZ: 0.48,
        rightZ: 0.21,
        rightHeel: 12,
        far: { hipY: -0.09, hipZ: 0.48, leftZ: 0.88, rightZ: 0.38, rightHeel: 26 },
      },
    ],
  },
};

const RAD = Math.PI / 180;
const UP = new Vector3(0, 1, 0);
/** Spacing of the average that softens the keys (s). */
const SOFT = 0.012;
/** How long the settle after a swing takes (s). */
export const SETTLE_SECONDS = 0.42;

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
export function swingCurves(authored: SwingSpec, far = false): (seconds: number) => SwingChannels {
  const spec = far
    ? { ...authored, keys: authored.keys.map((k) => ({ ...k, ...k.far })) }
    : authored;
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
  /** The lunge: the same bones and frames. */
  readonly far: { readonly quats: Float32Array; readonly positions: Float32Array };
  /** The weapon at contact, from the close version to the lunge in even steps of the blend. */
  readonly contacts: readonly WeaponPose[];
}

interface Baked {
  readonly quats: Float32Array;
  readonly positions: Float32Array;
}

/** How many blends between the close version and the lunge have their contact measured. */
const BLEND_STEPS = 33;
const FRAMES_PER_SECOND = 90;
/** The most a fist turns the weapon out of line with the forearm's own grip (radians). */
const WRIST_LIMIT = 55 * RAD;

export class SwingBuilder extends GaitBuilder {
  buildSwing(name: string, spec: SwingSpec): SwingClip {
    const seconds = phaseSeconds(spec, 4);
    const frames = Math.ceil(seconds * FRAMES_PER_SECOND) + 1;
    const near = this.bake(swingCurves(spec), seconds, frames);
    const far = this.bake(swingCurves(spec, true), seconds, frames);
    const contacts = this.contacts(near, far, (phaseSeconds(spec, 1) / seconds) * (frames - 1));
    this.reset();
    return {
      name,
      spec,
      seconds,
      frames,
      bones: this.all.map((b) => b.name),
      ...near,
      moved: this.movers.map((b) => b.name),
      far,
      contacts,
    };
  }

  private get movers(): Bone[] {
    return [this.hips, ...this.riders];
  }

  private bake(at: (seconds: number) => SwingChannels, seconds: number, frames: number): Baked {
    const { movers } = this;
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
    return { quats, positions };
  }

  /** Where the weapon is at frame `at` (not whole), for each step of the blend. */
  private contacts(near: Baked, far: Baked, at: number): WeaponPose[] {
    const grip = gripFrame(this.model);
    const hand = bone(this.model, this.bones.arms[1]![2]);
    if (!grip) return [];
    const { movers } = this;
    const n = this.all.length;
    const m = movers.length;
    const f = Math.floor(at);
    const u = at - f;
    const turned = (from: Float32Array, i: number) =>
      new Quaternion()
        .fromArray(from, (f * n + i) * 4)
        .slerp(new Quaternion().fromArray(from, ((f + 1) * n + i) * 4), u);
    const placed = (from: Float32Array, i: number) =>
      new Vector3()
        .fromArray(from, (f * m + i) * 3)
        .lerp(new Vector3().fromArray(from, ((f + 1) * m + i) * 3), u);
    return Array.from({ length: BLEND_STEPS }, (_, step) => {
      const w = step / (BLEND_STEPS - 1);
      this.all.forEach((b, i) =>
        b.quaternion.copy(turned(near.quats, i)).slerp(turned(far.quats, i), w),
      );
      movers.forEach((b, i) =>
        b.position.copy(placed(near.positions, i)).lerp(placed(far.positions, i), w),
      );
      this.model.updateMatrixWorld(true);
      const p = hand.localToWorld(grip.point.clone()).multiplyScalar(this.scale);
      const d = grip.axis.clone().applyQuaternion(hand.getWorldQuaternion(new Quaternion()));
      return { x: p.x, y: p.y, z: p.z, dx: d.x, dy: d.y, dz: d.z };
    });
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
      if (heel > 0) {
        // Up on the ball, then the toes: whichever is lowest stands on the ground.
        const turn = footRotation(-heel * RAD, yaw);
        const low = Math.min(...[L.ball, L.toeTip].map((p) => p.clone().applyQuaternion(turn).y));
        pose.ankle.y = Math.max(pose.ankle.y, flat.y + L.ball.y - low);
      }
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
