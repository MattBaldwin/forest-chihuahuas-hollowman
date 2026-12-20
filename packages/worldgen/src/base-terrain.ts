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
  private readonly zones: readonly ZoneSpec[];
  private readonly rings: RingMap;
  private readonly valleys: readonly Valley[];

  constructor(
    seed: string,
    zones: readonly ZoneSpec[],
    rings: RingMap,
    valleys: readonly Valley[],
  ) {
    this.zones = zones;
    this.rings = rings;
    this.valleys = valleys;
    this.hills = createNoise(`${seed}/terrain/hills`);
    this.bumps = createNoise(`${seed}/terrain/bumps`);
    this.radius = (zones[zones.length - 1] as ZoneSpec).outerRadius;
  }

  /** A zone terrain value at ring radius `rr`, blended smoothly across boundaries. */
  zoneValue(rr: number, get: (z: ZoneSpec) => number): number {
    const zones = this.zones;
    let value = get(zones[0] as ZoneSpec);
    for (let i = 0; i < zones.length - 1; i++) {
      const b = (zones[i] as ZoneSpec).outerRadius;
      if (rr < b - BLEND) break;
      value = mix(value, get(zones[i + 1] as ZoneSpec), smooth(b - BLEND, b + BLEND, rr));
    }
    return value;
  }

  height(x: number, z: number): number {
    const r = len2(x, z);
    const rr = this.rings.ringRadius(x, z);
    const relief = this.zoneValue(rr, (zn) => zn.terrain.relief);
    const roughness = this.zoneValue(rr, (zn) => zn.terrain.roughness);
    let h =
      0.5 *
      relief *
      (0.7 * this.hills.fbm(x / 230, z / 230, 4) +
        0.6 * roughness * this.bumps.fbm(x / 38, z / 38, 3));
    let flatten = 1;
    for (const v of this.valleys) {
      const d = r > v.radius ? r - v.radius : v.radius - r;
      flatten *= 1 - 0.85 * (1 - smooth(v.halfWidth * 0.6, v.halfWidth, d));
    }
    h *= flatten;
    h *= smooth(CAMP_CLEARING_RADIUS, CAMP_CLEARING_RADIUS + 25, r);
    h += RIM_HEIGHT * smooth(this.radius, this.radius + RIM_WIDTH, r);
    return h;
  }
}
