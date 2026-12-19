/**
 * Locomotion animation state machine (pure; no Three.js). Each frame it turns
 * a player's replicated movement mode and velocity into target weights and
 * playback rates for the locomotion clips, so animation follows the sim.
 */
import type { MovementMode } from '@fch/protocol';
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
  const w = zeroWeights();
  const speed = Math.max(0, input.speed);
  if (input.mode === 'AIRBORNE') {
    w[input.vy > t.jumpRiseSpeed ? 'jump' : 'fall'] = 1;
    return w;
  }
  if (input.mode === 'CROUCH') {
    const k = clamp((speed - t.idleSpeed) / Math.max(1e-6, t.crouchSpeed - t.idleSpeed), 0, 1);
    w.crouchIdle = 1 - k;
    w.crouchWalk = k;
    return w;
  }
  const stops: [LocomotionState, number][] = [
    ['idle', t.idleSpeed],
    ['walk', t.walkSpeed],
    ['run', t.runSpeed],
    ['sprint', t.sprintSpeed],
  ];
  if (speed <= stops[0]![1]) {
    w.idle = 1;
    return w;
  }
  for (let i = 1; i < stops.length; i++) {
    const [name, at] = stops[i]!;
    const [prevName, prevAt] = stops[i - 1]!;
    if (speed <= at) {
      const k = (speed - prevAt) / (at - prevAt);
      w[prevName] = 1 - k;
      w[name] = k;
      return w;
    }
  }
  w.sprint = 1;
  return w;
}

/** Playback rate for a clip so its stride matches the actual speed. */
export function playbackRate(
  state: LocomotionState,
  speed: number,
  t: LocomotionTuning = DEFAULT_LOCOMOTION_TUNING,
): number {
  const authored: Partial<Record<LocomotionState, number>> = {
    walk: t.walkSpeed,
    run: t.runSpeed,
    sprint: t.sprintSpeed,
    crouchWalk: t.crouchSpeed,
  };
  const at = authored[state];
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
  const out = zeroWeights();
  let sum = 0;
  for (const s of LOCOMOTION_STATES) {
    out[s] = damp(current[s], target[s], rate, dt);
    sum += out[s];
  }
  if (sum > 1e-6) for (const s of LOCOMOTION_STATES) out[s] /= sum;
  return out;
}
