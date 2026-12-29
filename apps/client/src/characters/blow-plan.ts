/**
 * How the blows of a one-handed stick go (#310): where the body is as it is drawn back, as it lands
 * and as it has gone through, and how fast it goes there. Everything between is `blow-body.ts`: one
 * smooth way from wherever the body is, at whatever speed it has.
 *
 * Angles are in degrees, + to the left and up; lengths in metres.
 */

/** What of the body a blow leads. Yaws are from straight ahead; the arm's and stick's from the chest. */
export const CHANNELS = [
  'hips',
  'ahead',
  'aside',
  'down',
  'chest',
  'lean',
  'tilt',
  'armRound',
  'armUp',
  'armOut',
  'stickRound',
  'stickUp',
  'leftRound',
  'leftUp',
  'leftOut',
] as const;
export type Channel = (typeof CHANNELS)[number];
export type Pose = Readonly<Record<Channel, number>>;
/** The channels in degrees; the rest are metres (`armOut`, `leftOut`: shares of the arm). */
export const TURNS: ReadonlySet<Channel> = new Set<Channel>([
  'hips',
  'chest',
  'lean',
  'tilt',
  'armRound',
  'armUp',
  'stickRound',
  'stickUp',
  'leftRound',
  'leftUp',
]);

export interface BlowPlan {
  /** Drawn back: it is here `strike` s before it lands (sooner when there is less time). */
  readonly load: Pose;
  readonly strike: number;
  /** As it lands. The arm and stick are only what it would be at nothing: a target decides them. */
  readonly lands: Pose;
  /** ... and how fast it goes then (per s). */
  readonly speed: Partial<Pose>;
  /** Gone through, `through` s after. */
  readonly past: Pose;
  readonly through: number;
  /** The foot that comes through with it: 0 the left, 1 the right. */
  readonly foot: 0 | 1;
}

/** Ready: the left foot in front, the stick up before the right shoulder. */
export const READY: Pose = {
  hips: -28,
  ahead: 0,
  aside: 0,
  down: 0.07,
  chest: -26,
  lean: 7,
  tilt: 0,
  armRound: -22,
  armUp: -38,
  armOut: 0.62,
  stickRound: 4,
  stickUp: 58,
  leftRound: 22,
  leftUp: -38,
  leftOut: 0.66,
};

export const PLANS: Readonly<Record<string, BlowPlan>> = {
  // From the right, the right foot coming through with it.
  forehand: {
    load: {
      ...READY,
      hips: -38,
      ahead: -0.03,
      down: 0.09,
      chest: -52,
      lean: 4,
      tilt: -4,
      armRound: -72,
      armUp: -4,
      armOut: 0.78,
      stickRound: -98,
      stickUp: 38,
      leftRound: 30,
      leftUp: -22,
      leftOut: 0.74,
    },
    strike: 0.122,
    lands: {
      ...READY,
      hips: 6,
      ahead: 0.08,
      down: 0.1,
      chest: 4,
      lean: 16,
      tilt: 3,
      armRound: -8,
      armUp: -6,
      armOut: 0.9,
      stickRound: 14,
      stickUp: 2,
      leftRound: 48,
      leftUp: -40,
      leftOut: 0.55,
    },
    speed: { hips: 280, chest: 440, armRound: 500, stickRound: 800, stickUp: -140, ahead: 0.5 },
    past: {
      ...READY,
      hips: 26,
      ahead: 0.1,
      down: 0.1,
      chest: 46,
      lean: 17,
      tilt: 7,
      armRound: 34,
      armUp: -14,
      armOut: 0.66,
      stickRound: 84,
      stickUp: 4,
      leftRound: 62,
      leftUp: -48,
      leftOut: 0.5,
    },
    through: 0.15,
    foot: 1,
  },
  // Back from the left, the left foot coming through.
  backhand: {
    load: {
      ...READY,
      hips: 30,
      ahead: 0,
      down: 0.1,
      chest: 48,
      lean: 9,
      tilt: 4,
      armRound: 42,
      armUp: -2,
      armOut: 0.6,
      stickRound: 92,
      stickUp: 26,
      leftRound: 50,
      leftUp: -46,
      leftOut: 0.5,
    },
    strike: 0.11,
    lands: {
      ...READY,
      hips: 2,
      ahead: 0.08,
      down: 0.1,
      chest: 6,
      lean: 14,
      tilt: -3,
      armRound: 2,
      armUp: -6,
      armOut: 0.88,
      stickRound: -4,
      stickUp: 4,
      leftRound: 46,
      leftUp: -36,
      leftOut: 0.6,
    },
    speed: { hips: -240, chest: -360, armRound: -420, stickRound: -620, ahead: 0.4 },
    past: {
      ...READY,
      hips: -26,
      ahead: 0.09,
      down: 0.09,
      chest: -44,
      lean: 12,
      tilt: -6,
      armRound: -52,
      armUp: 2,
      armOut: 0.86,
      stickRound: -72,
      stickUp: 16,
      leftRound: 26,
      leftUp: -30,
      leftOut: 0.72,
    },
    through: 0.15,
    foot: 0,
  },
  // From above, the whole weight stepping under it.
  overhead: {
    load: {
      ...READY,
      hips: -30,
      ahead: -0.04,
      down: 0.03,
      chest: -40,
      lean: -4,
      tilt: -6,
      armRound: -30,
      armUp: 48,
      armOut: 0.66,
      stickRound: -14,
      stickUp: 128,
      leftRound: 18,
      leftUp: 4,
      leftOut: 0.8,
    },
    strike: 0.12,
    lands: {
      ...READY,
      hips: 8,
      ahead: 0.12,
      down: 0.13,
      chest: 8,
      lean: 25,
      armRound: -10,
      armUp: 4,
      armOut: 0.92,
      stickRound: 6,
      stickUp: 12,
      leftRound: 44,
      leftUp: -44,
      leftOut: 0.55,
    },
    speed: { hips: 160, chest: 240, lean: 120, armUp: -420, stickUp: -760, down: 0.3, ahead: 0.6 },
    past: {
      ...READY,
      hips: 24,
      ahead: 0.14,
      down: 0.18,
      chest: 28,
      lean: 32,
      tilt: 4,
      armRound: 12,
      armUp: -44,
      armOut: 0.8,
      stickRound: 26,
      stickUp: -46,
      leftRound: 54,
      leftUp: -52,
      leftOut: 0.5,
    },
    through: 0.15,
    foot: 1,
  },
};
