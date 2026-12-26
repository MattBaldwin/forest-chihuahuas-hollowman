/**
 * A melee swing as the client draws it (#310, ADR 0073). Time is counted in phases, as the sim
 * counts them: 0 to 1 is the wind-up, 1 to 2 the follow-through (the sim's active ticks), 2 to 3
 * the recovery, and 3 to 4 a settle back to standing that plays only when nothing follows. The sim
 * lands a blow on what is in front at 1 exactly, on its first active tick, so that is where the
 * weapon touches: the fast part of the strike comes before it. Each swing is baked twice, for a
 * target close by and for one at the edge of reach (`far`, a lunge), and played as the blend that
 * touches at the target's distance (`contact.ts`). The poses come from `captured-swing.ts`.
 */
import type { BendPoints, WeaponPose } from './contact';

export interface SwingSpec {
  /** Seconds each phase is made for; the sim's own lengths stretch them. */
  readonly seconds: readonly [windup: number, active: number, recovery: number];
  /**
   * How much sooner the strike is on its way (0: as recorded). A recorded weapon that covers most
   * of its way just before it lands is drawn back in one picture and on the target in the next.
   */
  readonly early?: number;
}

/** How long the settle after a swing takes (s). */
export const SETTLE_SECONDS = 0.42;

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

/** `SwingClip.follows.at` runs over these phases of the swing before, in even steps. */
export const FOLLOWED = [1, 3] as const;

/** The phase a chained swing starts at when the one before it has got to `phase` (0: from its start). */
export function enterAt(follows: NonNullable<SwingClip['follows']>, phase: number): number {
  const { at } = follows;
  const u = (phase - FOLLOWED[0]) / (FOLLOWED[1] - FOLLOWED[0]);
  if (u < 0) return 0;
  return at[Math.min(at.length - 1, Math.round(u * (at.length - 1)))]!;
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
  /** How far the weapon's end (and the hips) have come by each frame (m), for a chained swing (`SwingLayer`). */
  readonly travel?: Float32Array;
  /** Bones it moves (the hips and what rides on them); positions per frame, then per bone. */
  readonly moved: readonly string[];
  readonly positions: Float32Array;
  /** The lunge: the same bones and frames. */
  readonly far: { readonly quats: Float32Array; readonly positions: Float32Array };
  /** The weapon at contact, from the close version to the lunge in even steps of the blend. */
  readonly contacts: readonly WeaponPose[];
  /** The swing it goes on from in a chain, and where it is taken up (`enterAt`). */
  readonly follows?: { readonly motion: string; readonly at: readonly number[] };
  /**
   * When each foot steps (phases, up and down), for a swing whose legs carry the body in as well:
   * left to a walk, they would change places on the way (`lunge-feet.ts`).
   */
  readonly lunge?: {
    readonly l: readonly (readonly [up: number, down: number])[];
    readonly r: readonly (readonly [up: number, down: number])[];
  };
  /** The waist and the weapon's shoulder at the same moments. */
  readonly bends: readonly BendPoints[];
}
