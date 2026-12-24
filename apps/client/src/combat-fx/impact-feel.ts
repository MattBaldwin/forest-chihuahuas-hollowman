/**
 * Hit-stop and camera shake (#40): pure, so the scaling and the comfort settings are tested.
 *
 * Hit-stop freezes the two fighters' animation for a moment (presentation only: the sim never
 * pauses). Camera shake is felt only by a player who dealt or took the blow. Both scale with how
 * much of the target's health the blow took, and both can be reduced or turned off; the system
 * "reduce motion" preference turns shake off and shortens hit-stop.
 */
import { hitSeverity } from './gore-treatment';

/** The player's setting for shake and hit-stop. */
export const IMPACT_EFFECT_LEVELS = ['FULL', 'REDUCED', 'OFF'] as const;
export type ImpactEffectLevel = (typeof IMPACT_EFFECT_LEVELS)[number];

export interface ImpactSettings {
  readonly impactEffects: ImpactEffectLevel;
  /** The system's `prefers-reduced-motion`. */
  readonly reducedMotion: boolean;
}

export interface Impact {
  readonly damage: number;
  readonly healthMax: number;
  readonly blocked: boolean;
  /** A parry: no damage, but the clash is the hardest-felt moment. */
  readonly parried: boolean;
  /** How the local player is involved: shake is theirs only. */
  readonly local: 'NONE' | 'ATTACKER' | 'VICTIM';
}

export interface ImpactFeel {
  /** How long the two fighters' animation holds still (ms). */
  readonly hitStopMs: number;
  /** Shake strength 0..1 (the camera turns it into a short, decaying rotation). */
  readonly shake: number;
}

/** Agent's choice, tuned by feel: a full-severity clean hit holds 110 ms. */
const HIT_STOP_MIN_MS = 35;
const HIT_STOP_MAX_MS = 110;
const PARRY_STOP_MS = 120;
const SCALE: Readonly<Record<ImpactEffectLevel, number>> = { FULL: 1, REDUCED: 0.4, OFF: 0 };

export function impactFeel(impact: Impact, settings: ImpactSettings): ImpactFeel {
  const scale = SCALE[settings.impactEffects];
  if (scale === 0) return { hitStopMs: 0, shake: 0 };
  const severity = impact.parried ? 1 : hitSeverity(impact.damage, impact.healthMax);
  if (severity === 0) return { hitStopMs: 0, shake: 0 };
  const blockedFactor = impact.blocked ? 0.5 : 1;
  const stop = impact.parried
    ? PARRY_STOP_MS
    : (HIT_STOP_MIN_MS + (HIT_STOP_MAX_MS - HIT_STOP_MIN_MS) * severity) * blockedFactor;
  // Reduced motion: no shake, and hit-stop no longer than the REDUCED level gives.
  const stopScale = settings.reducedMotion ? Math.min(scale, SCALE.REDUCED) : scale;
  const who = impact.local === 'VICTIM' ? 1 : impact.local === 'ATTACKER' ? 0.45 : 0;
  const shake = settings.reducedMotion ? 0 : severity * blockedFactor * who * scale;
  return { hitStopMs: Math.round(stop * stopScale), shake: Math.min(1, shake) };
}

/**
 * A camera shake as a decaying wobble: given the time since it started and its strength, the
 * small yaw, pitch and roll (radians) to add to the camera. Smooth (sums of sines), never random,
 * so it reads as a jolt and not as noise.
 */
export const SHAKE_SECONDS = 0.35;
const SHAKE_MAX_RAD = 0.022;

export function shakeOffset(
  t: number,
  strength: number,
  out: { yaw: number; pitch: number; roll: number },
): { yaw: number; pitch: number; roll: number } {
  if (!(strength > 0) || t < 0 || t >= SHAKE_SECONDS) {
    out.yaw = 0;
    out.pitch = 0;
    out.roll = 0;
    return out;
  }
  const decay = (1 - t / SHAKE_SECONDS) ** 2;
  const a = SHAKE_MAX_RAD * strength * decay;
  out.yaw = a * Math.sin(t * 71) * 0.7;
  out.pitch = a * Math.sin(t * 53 + 1.3);
  out.roll = a * Math.sin(t * 37 + 2.1) * 0.5;
  return out;
}
