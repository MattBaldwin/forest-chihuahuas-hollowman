import { len2 } from './det-math';
import { createNoise, type Noise2D } from './noise';
import type { ZoneLayout, ZoneSpec } from './types';

/** Flat clearing around the camp, in metres (agent's choice). */
export const CAMP_CLEARING_RADIUS = 30;
/** Ring boundaries wander by up to this much, so rings are not perfect circles. */
export const BOUNDARY_WOBBLE = 12;
/** The world edge: the ground rises this high over this distance beyond the outer ring. */
export const RIM_HEIGHT = 70;
export const RIM_WIDTH = 50;

export function sortZones(zones: readonly ZoneSpec[]): ZoneSpec[] {
  const sorted = [...zones].sort((a, b) => a.ring - b.ring);
  if (sorted.length === 0) throw new RangeError('Worldgen needs at least one zone');
  sorted.forEach((z, i) => {
    if (z.ring !== i + 1) throw new RangeError(`Zone rings must be 1..N, got ${z.ring} at ${i}`);
  });
  return sorted;
}

export function toLayout(zones: readonly ZoneSpec[]): ZoneLayout[] {
  return zones.map(({ id, ring, innerRadius, outerRadius, difficulty, lootTier }) => ({
    id,
    ring,
    innerRadius,
    outerRadius,
    difficulty,
    lootTier,
  }));
}

/** Maps positions to rings, with wobbly boundaries keyed by the seed. */
export class RingMap {
  private readonly wobble: Noise2D;
  readonly zones: readonly ZoneLayout[];

  constructor(seed: string, zones: readonly ZoneLayout[]) {
    this.zones = zones;
    this.wobble = createNoise(`${seed}/rings/wobble`);
  }

  /** Distance from camp after boundary wobble; compare with zone radii. */
  ringRadius(x: number, z: number): number {
    const r = len2(x, z);
    // Fade the wobble in away from the camp so the clearing stays round.
    const fade = r < 60 ? r / 60 : 1;
    return r + this.wobble.fbm(x / 90, z / 90, 2) * BOUNDARY_WOBBLE * fade;
  }

  /** Index into `zones` (0-based) at a position. Beyond the last ring, the last ring. */
  indexAt(x: number, z: number): number {
    const r = this.ringRadius(x, z);
    const zones = this.zones;
    for (let i = 0; i < zones.length; i++) {
      if (r < (zones[i] as ZoneLayout).outerRadius) return i;
    }
    return zones.length - 1;
  }
}
