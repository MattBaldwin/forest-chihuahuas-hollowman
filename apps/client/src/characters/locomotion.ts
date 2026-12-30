/**
 * Locomotion animation state machine (pure; no Three.js). Each frame it turns
 * a player's replicated movement mode and velocity into target weights and
 * playback rates for the locomotion clips, so animation follows the sim.
 */
import type { CombatAction, MovementMode } from '@fch/protocol';
import { clamp, damp } from '@fch/shared';
import type { SwingDrive } from './swing-layer';

export const LOCOMOTION_STATES = [
  'idle',
  'walk',
  'run',
  'sprint',
  'crouchIdle',
  'crouchWalk',
  'jump',
  'fall',
  // Directional steps (#231): blended in by the direction of travel relative to the facing.
  'strafeLeft',
  'strafeRight',
  'backpedal',
] as const;
export type LocomotionState = (typeof LOCOMOTION_STATES)[number];

export type LocomotionWeights = Record<LocomotionState, number>;

export interface LocomotionInput {
  mode: MovementMode;
  /** Horizontal speed, m/s. */
  speed: number;
  /** Vertical velocity, m/s (+ up). */
  vy: number;
  /**
   * Direction of travel relative to the body's facing (radians; 0 ahead, +PI/2 to its left, as
   * yaw turns). Omitted: straight ahead. Turning to move keeps it near 0; strafing (block,
   * attack wind-up) steps sideways or back (#231).
   */
  heading?: number;
  /** The combat action (#40), from the snapshot or prediction; `NONE` when omitted. */
  action?: CombatAction;
  /**
   * The local player's authored attack this frame, by prediction (#310); null for none. Omitted
   * for others: theirs are announced by `ATTACK_STARTED` (`CharacterView.startSwing`).
   */
  swing?: SwingDrive | null;
}

/** The speeds the clips were authored for, so playback rate matches ground speed (no foot sliding). */
export interface LocomotionTuning {
  /** Below this speed the character is standing still. */
  idleSpeed: number;
  walkSpeed: number;
  runSpeed: number;
  sprintSpeed: number;
  crouchSpeed: number;
  /** Ground speeds of the side-step and backpedal clips. */
  strafeSpeed: number;
  backpedalSpeed: number;
  /** Rising faster than this while airborne plays the jump; otherwise fall. */
  jumpRiseSpeed: number;
  /** How fast weights cross-fade (1/s). */
  blendRate: number;
  /** The same between a walk, a run and a sprint. */
  paceRate: number;
  /**
   * The same while standing up out of a crouch or stopping a sneak: the hips move up to a third
   * of a metre, or the feet change places, and at `blendRate` the body jumps (#262).
   */
  crouchOutRate: number;
  /** And while going down into one from standing: at `blendRate` that is a drop of four pictures (#326). */
  crouchInRate: number;
}

/**
 * The player gaits (#231, `gait.ts`): a walk for a part-pushed stick, the jog the sim's full push
 * moves at (its walk speed, 3.6 m/s) on the `run` state, and the run its sprint moves at.
 */
export const DEFAULT_LOCOMOTION_TUNING: LocomotionTuning = {
  idleSpeed: 0.15,
  walkSpeed: 1.5,
  runSpeed: 3.6,
  sprintSpeed: 6.4,
  crouchSpeed: 1.7,
  strafeSpeed: 1.25,
  backpedalSpeed: 1.3,
  jumpRiseSpeed: 0.5,
  blendRate: 12,
  paceRate: 3,
  crouchOutRate: 8,
  crouchInRate: 9,
};

export function zeroWeights(): LocomotionWeights {
  return Object.fromEntries(LOCOMOTION_STATES.map((s) => [s, 0])) as LocomotionWeights;
}

/**
 * Target clip weights (summing to 1) for an input. Standing locomotion blends
 * idle → walk → run → sprint by speed, so a player accelerating or slowing
 * moves smoothly between clips.
 */
export function targetWeights(
  input: LocomotionInput,
  t: LocomotionTuning = DEFAULT_LOCOMOTION_TUNING,
): LocomotionWeights {
  return weightsRecord(targetWeightsInto(input, t, new Float64Array(STATE_COUNT)));
}

/** From this speed up the steps are the walk's own, taken slower, with no standing mixed in (m/s). */
const WALKS_FROM = 0.4;

/** Number of locomotion states; `WeightArray` index = position in `LOCOMOTION_STATES`. */
export const STATE_COUNT = LOCOMOTION_STATES.length;
const IDLE = 0;
const WALK = 1;
const RUN = 2;
const SPRINT = 3;
const CROUCH_IDLE = 4;
const CROUCH_WALK = 5;
const JUMP = 6;
const FALL = 7;
const STRAFE_LEFT = 8;
const STRAFE_RIGHT = 9;
const BACKPEDAL = 10;

/**
 * Weights as a typed array indexed like `LOCOMOTION_STATES`: what the per-frame path uses, because
 * writing doubles into a typed array never allocates (V8 boxes a double written through a dynamic
 * string key into a record).
 */
export type WeightArray = Float64Array;

/** Out of a run into a step back (1/s): at once, the foot that is out in front was behind in two frames (#372). */
const REVERSES = 7;

/** How fast `current` blends towards `input`'s weights (1/s): slower into a crouch and out of one. */
export function blendRateFor(
  input: LocomotionInput,
  current: WeightArray,
  t: LocomotionTuning,
): number {
  const sneaking = current[CROUCH_WALK]! > 0;
  const out =
    input.mode === 'CROUCH'
      ? sneaking && input.speed <= t.idleSpeed
      : sneaking || current[CROUCH_IDLE]! > 0;
  if (out) return t.crouchOutRate;
  const down = current[CROUCH_WALK]! + current[CROUCH_IDLE]!;
  if (input.mode === 'CROUCH' && down < 0.98) return t.crouchInRate;
  // On its way at another pace: the feet of two gaits are up to 20 cm apart, and a quick blend
  // drags the one that stands (#310).
  if (Math.abs(input.heading ?? 0) > Math.PI / 2 && current[RUN]! + current[SPRINT]! > 0.1)
    return REVERSES;
  const paces = current[WALK]! + current[RUN]! + current[SPRINT]!;
  return input.mode !== 'CROUCH' &&
    paces > 0.999 &&
    input.speed > WALKS_FROM &&
    Math.abs(input.heading ?? 0) < 0.5
    ? t.paceRate
    : t.blendRate;
}

/** A record view of a weight array (for tests and debugging; allocates). */
export function weightsRecord(w: WeightArray): LocomotionWeights {
  const out = zeroWeights();
  LOCOMOTION_STATES.forEach((s, i) => (out[s] = w[i]!));
  return out;
}

/** `targetWeights`, written into `out` (no allocation; for the per-frame path). */
export function targetWeightsInto(
  input: LocomotionInput,
  t: LocomotionTuning,
  out: WeightArray,
  /** False for a rig with no side-steps or backpedal: every direction plays its forward gait. */
  directional = true,
): WeightArray {
  out.fill(0);
  const speed = Math.max(0, input.speed);
  if (input.mode === 'AIRBORNE') {
    out[input.vy > t.jumpRiseSpeed ? JUMP : FALL] = 1;
    return out;
  }
  if (input.mode === 'CROUCH') {
    const k = clamp((speed - t.idleSpeed) / Math.max(1e-6, t.crouchSpeed - t.idleSpeed), 0, 1);
    out[CROUCH_IDLE] = 1 - k;
    out[CROUCH_WALK] = k;
    return out;
  }
  // Standing: idle → walk → run → sprint by speed.
  if (speed <= t.idleSpeed) {
    out[IDLE] = 1;
  } else if (speed <= t.walkSpeed) {
    // Rises fast: mostly standing, a stepping foot would not clear the ground, and shuffle (#310).
    const k = Math.min(1, Math.sqrt((speed - t.idleSpeed) / (WALKS_FROM - t.idleSpeed)));
    out[IDLE] = 1 - k;
    out[WALK] = k;
  } else if (speed <= t.runSpeed) {
    const k = (speed - t.walkSpeed) / (t.runSpeed - t.walkSpeed);
    out[WALK] = 1 - k;
    out[RUN] = k;
  } else if (speed <= t.sprintSpeed) {
    const k = (speed - t.runSpeed) / (t.sprintSpeed - t.runSpeed);
    out[RUN] = 1 - k;
    out[SPRINT] = k;
  } else {
    out[SPRINT] = 1;
  }
  const heading = input.heading ?? 0;
  if (directional && heading !== 0 && speed > t.idleSpeed) {
    // Share the moving part between ahead, behind and either side by the direction of travel
    // (cos² + sin² = 1), so a diagonal blends a step with a side-step.
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    const ahead = c > 0 ? c * c : 0;
    const behind = c < 0 ? c * c : 0;
    // Side-steps and the backpedal are slower than a walk: blend out of idle by the speed of
    // the steps that direction takes, so a full-speed side-step has no idle mixed in (its feet
    // would slide).
    const full = ahead * t.walkSpeed + s * s * t.strafeSpeed + behind * t.backpedalSpeed;
    const moving =
      speed >= full ? 1 : clamp((speed - t.idleSpeed) / Math.max(1e-6, full - t.idleSpeed), 0, 1);
    if (out[IDLE]! > 0) {
      out[IDLE] = 1 - moving;
      out[WALK] = moving;
    }
    out[WALK] = out[WALK]! * ahead;
    out[RUN] = out[RUN]! * ahead;
    out[SPRINT] = out[SPRINT]! * ahead;
    out[BACKPEDAL] = moving * behind;
    out[STRAFE_LEFT] = s > 0 ? moving * s * s : 0;
    out[STRAFE_RIGHT] = s < 0 ? moving * s * s : 0;
  }
  return out;
}

/** The ground speed a state's clip was authored for, or undefined when it has none (idle, jump). */
export function authoredSpeed(
  state: LocomotionState,
  t: LocomotionTuning = DEFAULT_LOCOMOTION_TUNING,
): number | undefined {
  return state === 'walk'
    ? t.walkSpeed
    : state === 'run'
      ? t.runSpeed
      : state === 'sprint'
        ? t.sprintSpeed
        : state === 'crouchWalk'
          ? t.crouchSpeed
          : state === 'strafeLeft' || state === 'strafeRight'
            ? t.strafeSpeed
            : state === 'backpedal'
              ? t.backpedalSpeed
              : undefined;
}

/** Playback rate for a clip so its stride matches the actual speed. */
export function playbackRate(
  state: LocomotionState,
  speed: number,
  t: LocomotionTuning = DEFAULT_LOCOMOTION_TUNING,
): number {
  const at = authoredSpeed(state, t);
  if (at === undefined) return 1;
  return clamp(speed / at, 0.5, 1.5);
}

/** Cross-fade current weights towards a target, renormalized to sum to 1. */
export function blendWeights(
  current: LocomotionWeights,
  target: LocomotionWeights,
  rate: number,
  dt: number,
): LocomotionWeights {
  const a = new Float64Array(STATE_COUNT);
  const b = new Float64Array(STATE_COUNT);
  LOCOMOTION_STATES.forEach((s, i) => {
    a[i] = current[s];
    b[i] = target[s];
  });
  return weightsRecord(blendWeightsInto(a, b, rate, dt, a));
}

/** `blendWeights` on weight arrays, written into `out` (which may be `current`; no allocation). */
/** A blend weight below this, fading towards zero, is zero: the clip no longer shows. */
export const FADED_WEIGHT = 0.002;

export function blendWeightsInto(
  current: WeightArray,
  target: WeightArray,
  rate: number,
  dt: number,
  out: WeightArray,
): WeightArray {
  let sum = 0;
  for (let i = 0; i < STATE_COUNT; i++) {
    const t = target[i]!;
    const w = damp(current[i]!, t, rate, dt);
    // Damping never reaches zero by itself: a fading clip snaps to zero once it no longer shows,
    // so the character view can switch its action off (#157).
    out[i] = t === 0 && w < FADED_WEIGHT ? 0 : w;
    sum += out[i]!;
  }
  if (sum > 1e-6) for (let i = 0; i < STATE_COUNT; i++) out[i] = out[i]! / sum;
  return out;
}

/**
 * The travel direction relative to the body's facing (radians, -π..π; positive is to the body's
 * left), from a ground velocity and the body's yaw in the sim's convention (forward is
 * (-sin yaw, -cos yaw)). 0 when barely moving.
 */
export function headingOf(vx: number, vz: number, yaw: number): number {
  if (vx * vx + vz * vz < 1e-4) return 0;
  const d = Math.atan2(-vx, -vz) - yaw;
  return Math.atan2(Math.sin(d), Math.cos(d));
}
