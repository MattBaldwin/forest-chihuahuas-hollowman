/**
 * Pure mixing math for the spatial audio system (#75): which zone rings and phases are heard,
 * how emitters fade with distance, and the forest's muffling of far sounds. No Web Audio here,
 * so it is unit-tested directly. Every function writes into caller-owned storage: the frame
 * allocates nothing.
 */
import { PHASES, type Phase } from '@fch/protocol';

/** Metres over which neighbouring zone rings' ambience crossfades (the look's air band, #31). */
export const ZONE_BLEND_METRES = 40;

/** Seconds the ambience takes to move from one phase's beds to the next. */
export const PHASE_CROSSFADE_SECONDS = 20;

export const dbToGain = (db: number): number => Math.pow(10, db / 20);

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

export interface Ring {
  innerRadius: number;
  outerRadius: number;
}

/**
 * Each ring's share of the ambience at distance `r` from the camp (summing to 1), crossfading
 * over `ZONE_BLEND_METRES` centred on each boundary. `rings` are ordered from the camp out.
 */
export function zoneWeights(r: number, rings: readonly Ring[], out: Float64Array): Float64Array {
  out.fill(0);
  const n = rings.length;
  if (n === 0) return out;
  let i = 0;
  while (i < n - 1 && r >= rings[i]!.outerRadius) i++;
  out[i] = 1;
  const half = ZONE_BLEND_METRES / 2;
  // Blend into the next ring outward, or the previous one inward, near a boundary.
  if (i < n - 1) {
    const edge = rings[i]!.outerRadius;
    if (r > edge - half) {
      const k = smooth((r - (edge - half)) / ZONE_BLEND_METRES);
      out[i] = 1 - k;
      out[i + 1] = k;
    }
  }
  if (i > 0) {
    const edge = rings[i]!.innerRadius;
    if (r < edge + half) {
      const k = smooth((r - (edge - half)) / ZONE_BLEND_METRES);
      out[i] = k;
      out[i - 1] = 1 - k;
    }
  }
  return out;
}

export const PHASE_INDEX: Readonly<Record<Phase, number>> = { DAY: 0, DUSK: 1, NIGHT: 2, DAWN: 3 };

/**
 * Move phase weights toward `phase` at a constant rate (a full swap takes
 * `PHASE_CROSSFADE_SECONDS`), keeping them summing to 1. `snap` jumps straight there.
 */
export function stepPhaseWeights(
  weights: Float64Array,
  phase: Phase,
  dt: number,
  snap = false,
): Float64Array {
  const target = PHASE_INDEX[phase];
  if (snap) {
    weights.fill(0);
    weights[target] = 1;
    return weights;
  }
  const step = dt / PHASE_CROSSFADE_SECONDS;
  let others = 0;
  for (let i = 0; i < PHASES.length; i++) {
    if (i === target) continue;
    weights[i] = Math.max(0, weights[i]! - step);
    others += weights[i]!;
  }
  weights[target] = 1 - others;
  return weights;
}

/**
 * How a far sound is muffled by the trees between it and the listener: a falling low-pass
 * cutoff and a little level. An approximation (no ray casts): the forest is dense everywhere
 * except the camp clearing, so the muffling grows with the distance the sound travels through
 * trees. Ray-cast terrain or structure occlusion can replace this later behind the same output.
 */
export interface Occlusion {
  /** Low-pass cutoff, Hz. */
  cutoff: number;
  /** Extra gain, 0..1. */
  gain: number;
}

/** Metres a sound travels before the trees start to muffle it. */
export const OCCLUSION_CLEAR_METRES = 8;
/** Metres of forest over which muffling reaches its full strength. */
export const OCCLUSION_FULL_METRES = 90;
export const OCCLUSION_OPEN_CUTOFF = 20000;
export const OCCLUSION_MIN_CUTOFF = 700;
export const OCCLUSION_MIN_GAIN = 0.55;

/**
 * Occlusion of a sound `distance` metres away, of which `clearMetres` cross open ground (the
 * camp clearing). Written into `out`.
 */
export function occlusion(distance: number, clearMetres: number, out: Occlusion): Occlusion {
  const forest = Math.max(0, distance - Math.max(clearMetres, OCCLUSION_CLEAR_METRES));
  const k = smooth(forest / OCCLUSION_FULL_METRES);
  // Exponential in frequency, so the cutoff falls evenly to the ear.
  out.cutoff = OCCLUSION_OPEN_CUTOFF * Math.pow(OCCLUSION_MIN_CUTOFF / OCCLUSION_OPEN_CUTOFF, k);
  out.gain = 1 - (1 - OCCLUSION_MIN_GAIN) * k;
  return out;
}

/**
 * Metres of the straight line between two points (x, z) that lie inside the camp clearing
 * (a circle of `radius` round the origin): the open ground a sound crosses unmuffled.
 */
export function clearingCrossing(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  radius: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return 0;
  // Solve |a + t d| = radius for t in [0, 1].
  const a = dx * dx + dz * dz;
  const b = 2 * (ax * dx + az * dz);
  const c = ax * ax + az * az - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc <= 0) return 0;
  const s = Math.sqrt(disc);
  const t0 = Math.max(0, (-b - s) / (2 * a));
  const t1 = Math.min(1, (-b + s) / (2 * a));
  return t1 > t0 ? (t1 - t0) * len : 0;
}

/**
 * An emitter layer's level at `distance`: 1 inside [near, far], fading to 0 over `width` metres
 * outside it. No range: always 1.
 */
export function distanceFade(
  distance: number,
  range: readonly [number, number] | undefined,
  width: number,
): number {
  if (!range) return 1;
  const [near, far] = range;
  if (distance < near) return smooth(1 - (near - distance) / width);
  if (distance > far) return smooth(1 - (distance - far) / width);
  return 1;
}
