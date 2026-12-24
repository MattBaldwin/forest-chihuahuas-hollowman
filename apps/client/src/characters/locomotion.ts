/**
 * Locomotion animation state machine (pure; no Three.js). Each frame it turns
 * a player's replicated movement mode and velocity into target weights and
 * playback rates for the locomotion clips, so animation follows the sim.
 */
import type { CombatAction, MovementMode } from '@fch/protocol';
import { clamp, damp } from '@fch/shared';

export const LOCOMOTION_STATES = [
  'idle',
  'walk',
  'run',
  'sprint',
  'crouchIdle',
  'crouchWalk',
  'jump',
  'fall',
] as const;
export type LocomotionState = (typeof LOCOMOTION_STATES)[number];

export type LocomotionWeights = Record<LocomotionState, number>;

export interface LocomotionInput {
  mode: MovementMode;
  /** Horizontal speed, m/s. */
  speed: number;
  /** Vertical velocity, m/s (+ up). */
  vy: number;
  /** The combat action (#40), from the snapshot or prediction; `NONE` when omitted. */
  action?: CombatAction;
}

/** The speeds the clips were authored for, so playback rate matches ground speed (no foot sliding). */
export interface LocomotionTuning {
  /** Below this speed the character is standing still. */
  idleSpeed: number;
  walkSpeed: number;
  runSpeed: number;
  sprintSpeed: number;
  crouchSpeed: number;
  /** Rising faster than this while airborne plays the jump; otherwise fall. */
  jumpRiseSpeed: number;
  /** How fast weights cross-fade (1/s). */
  blendRate: number;
}

export const DEFAULT_LOCOMOTION_TUNING: LocomotionTuning = {
  idleSpeed: 0.15,
  walkSpeed: 3.6,
  runSpeed: 5,
  sprintSpeed: 6.4,
  crouchSpeed: 1.7,
  jumpRiseSpeed: 0.5,
  blendRate: 12,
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

/**
 * Weights as a typed array indexed like `LOCOMOTION_STATES`: what the per-frame path uses, because
 * writing doubles into a typed array never allocates (V8 boxes a double written through a dynamic
 * string key into a record).
 */
export type WeightArray = Float64Array;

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
    const k = (speed - t.idleSpeed) / (t.walkSpeed - t.idleSpeed);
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
