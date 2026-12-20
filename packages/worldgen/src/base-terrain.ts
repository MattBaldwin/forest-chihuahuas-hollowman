import { len2, mix, smooth } from './det-math';
import { CAMP_CLEARING_RADIUS, RIM_HEIGHT, RIM_WIDTH, type RingMap } from './layout';
import { createNoise, type Noise2D } from './noise';
import type { ZoneSpec } from './types';

/** Zone terrain values blend over this distance either side of a ring boundary. */
const BLEND = 40;

/** A low, flattened band where a ring's watercourse runs, so water can flow without gorges. */
export interface Valley {
  radius: number;
  halfWidth: number;
}

/**
 * The ground before features: rolling noise hills whose height and bumpiness come from each
 * zone's content, flattened in the camp clearing and along watercourse valleys, rising into a
 * steep rim beyond the outer ring.
 */
export class BaseTerrain {
  private readonly hills: Noise2D;
  private readonly bumps: Noise2D;
  readonly radius: number;
  private readonly rings: RingMap;
  // Flat copies of the zone and valley numbers: `height()` runs for every heightmap sample.
  private readonly bounds: Float64Array;
  private readonly reliefs: Float64Array;
  private readonly roughs: Float64Array;
  private readonly valleyRadius: Float64Array;
  private readonly valleyHalf: Float64Array;

  constructor(
    seed: string,
    zones: readonly ZoneSpec[],
    rings: RingMap,
    valleys: readonly Valley[],
  ) {
    this.rings = rings;
    this.hills = createNoise(`${seed}/terrain/hills`);
    this.bumps = createNoise(`${seed}/terrain/bumps`);
    this.radius = (zones[zones.length - 1] as ZoneSpec).outerRadius;
    this.bounds = Float64Array.from(zones, (z) => z.outerRadius);
    this.reliefs = Float64Array.from(zones, (z) => z.terrain.relief);
    this.roughs = Float64Array.from(zones, (z) => z.terrain.roughness);
    this.valleyRadius = Float64Array.from(valleys, (v) => v.radius);
    this.valleyHalf = Float64Array.from(valleys, (v) => v.halfWidth);
  }

  /** A per-zone value (`values[i]` for zone i) at ring radius `rr`, blended across boundaries. */
  private zoneValue(rr: number, values: Float64Array): number {
    let value = values[0] as number;
    for (let i = 0; i < values.length - 1; i++) {
      const b = this.bounds[i] as number;
      if (rr < b - BLEND) break;
      value = mix(value, values[i + 1] as number, smooth(b - BLEND, b + BLEND, rr));
    }
    return value;
  }

  height(x: number, z: number): number {
    const r = len2(x, z);
    const rr = this.rings.ringRadius(x, z);
    const relief = this.zoneValue(rr, this.reliefs);
    const roughness = this.zoneValue(rr, this.roughs);
    let h =
      0.5 *
      relief *
      (0.7 * this.hills.fbm(x / 230, z / 230, 4) +
        0.6 * roughness * this.bumps.fbm(x / 38, z / 38, 3));
    let flatten = 1;
    for (let i = 0; i < this.valleyRadius.length; i++) {
      const vr = this.valleyRadius[i] as number;
      const hw = this.valleyHalf[i] as number;
      const d = r > vr ? r - vr : vr - r;
      // Beyond the valley the factor is exactly 1; skip the work.
      if (d >= hw) continue;
      flatten *= 1 - 0.85 * (1 - smooth(hw * 0.6, hw, d));
    }
    h *= flatten;
    if (r < CAMP_CLEARING_RADIUS + 25)
      h *= smooth(CAMP_CLEARING_RADIUS, CAMP_CLEARING_RADIUS + 25, r);
    if (r > this.radius) h += RIM_HEIGHT * smooth(this.radius, this.radius + RIM_WIDTH, r);
    return h;
  }
}
