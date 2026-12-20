import { len2 } from './det-math';
import { FeatureIndex, type FeatureHit } from './feature-index';
import { DEEP_WATER_DEPTH } from './features';
import { sampleHeightmap } from './heightmap';
import { RIM_WIDTH, RingMap } from './layout';
import {
  FEATURE_TYPES,
  type FeatureKind,
  type FeatureType,
  type WorldData,
  type ZoneLayout,
} from './types';

export interface WaterSample {
  /** Water depth above the ground, in metres (> 0). */
  depth: number;
  /** Height of the water surface. */
  surface: number;
  /** Current, in m/s (zero in bogs). */
  flowX: number;
  flowZ: number;
  /** Too deep to wade (`depth > DEEP_WATER_DEPTH`). */
  deep: boolean;
  featureId: number;
  kind: FeatureKind;
}

export interface GullySample {
  featureId: number;
  kind: 'GULLY' | 'RAVINE';
  /** How far below the surrounding ground this point is carved. */
  depth: number;
  /** Full depth of the gully here (centre line). */
  fullDepth: number;
  /** On the flat floor (ambush ground), rather than on a wall. */
  onFloor: boolean;
  /** Distance from the centre line. */
  distance: number;
}

const FEATURE_BIT: Readonly<Record<FeatureType, number>> = Object.fromEntries(
  FEATURE_TYPES.map((t, i) => [t, 1 << i]),
) as Record<FeatureType, number>;

/** Bit mask of feature types, bit i = `FEATURE_TYPES[i]`. */
export function featureBit(type: FeatureType): number {
  return FEATURE_BIT[type];
}

/**
 * Read-only questions about a generated world: ground height and slope, which zone a point is
 * in, water depth and current, gullies, and which features cover a point. Pure functions of the
 * `WorldData`, so the server sim, the client's prediction and worldgen placement agree.
 */
export class TerrainQueries {
  readonly index: FeatureIndex;
  private readonly rings: RingMap;
  readonly world: WorldData;

  constructor(world: WorldData) {
    this.world = world;
    this.rings = new RingMap(world.seed, world.zones);
    this.index = new FeatureIndex(world.features, world.radius + RIM_WIDTH + 60);
  }

  get zones(): readonly ZoneLayout[] {
    return this.world.zones;
  }

  /** Ground height (bilinear over the heightmap the physics collider is built from). */
  heightAt(x: number, z: number): number {
    return sampleHeightmap(this.world.heightmap, x, z);
  }

  /** Steepness as rise over run (0 = flat, 1 = 45°). `Math.atan(slope)` gives the angle. */
  slopeAt(x: number, z: number): number {
    const e = this.world.heightmap.cellSize;
    const gx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    const gz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    return len2(gx, gz);
  }

  /** Distance from the camp centre. */
  distanceFromCamp(x: number, z: number): number {
    return len2(x, z);
  }

  /** Inside the playable radius (beyond it the ground rises into the rim). */
  isInBounds(x: number, z: number): boolean {
    return len2(x, z) <= this.world.radius;
  }

  /** The zone ring at a position. Beyond the outer ring, the outer ring. */
  zoneAt(x: number, z: number): ZoneLayout {
    return this.world.zones[this.rings.indexAt(x, z)] as ZoneLayout;
  }

  /** The 1-based ring number at a position. */
  ringAt(x: number, z: number): number {
    return this.rings.indexAt(x, z) + 1;
  }

  /** Water at a point (deepest if streams and bogs overlap), or null on dry ground. */
  waterAt(x: number, z: number): WaterSample | null {
    const ground = this.heightAt(x, z);
    let best: WaterSample | null = null;
    this.index.forEachHit(x, z, (hit: FeatureHit) => {
      const f = hit.feature;
      if (f.type !== 'STREAM' && f.type !== 'BOG') return;
      const depth = hit.level - ground;
      if (!(depth > 0) || (best && best.depth >= depth)) return;
      const speed = f.type === 'STREAM' && hit.d <= hit.core ? (f.flow?.[hit.seg] ?? 0) : 0;
      best = {
        depth,
        surface: hit.level,
        flowX: hit.dirX * speed,
        flowZ: hit.dirZ * speed,
        deep: depth > DEEP_WATER_DEPTH,
        featureId: f.id,
        kind: f.kind,
      };
    });
    return best;
  }

  waterDepthAt(x: number, z: number): number {
    return this.waterAt(x, z)?.depth ?? 0;
  }

  /** Water current at a point in m/s ({0, 0} out of moving water). */
  flowAt(x: number, z: number): { x: number; z: number } {
    const w = this.waterAt(x, z);
    return w ? { x: w.flowX, z: w.flowZ } : { x: 0, z: 0 };
  }

  /** The gully or ravine at a point, or null. */
  gullyAt(x: number, z: number): GullySample | null {
    let best: GullySample | null = null;
    this.index.forEachHit(x, z, (hit: FeatureHit) => {
      const f = hit.feature;
      if (f.type !== 'GULLY') return;
      const t = hit.d <= hit.core ? 0 : (hit.d - hit.core) / (hit.halfWidth - hit.core);
      const s = t >= 1 ? 0 : 1 - t * t * (3 - 2 * t);
      const depth = hit.magnitude * s;
      if (best && best.depth >= depth) return;
      best = {
        featureId: f.id,
        kind: f.kind === 'RAVINE' ? 'RAVINE' : 'GULLY',
        depth,
        fullDepth: hit.magnitude,
        onFloor: hit.d <= hit.core,
        distance: hit.d,
      };
    });
    return best;
  }

  /** Bit mask of the feature types covering a point (see `featureBit`). */
  coverageMask(x: number, z: number): number {
    let mask = 0;
    this.index.forEachHit(x, z, (hit) => {
      mask |= FEATURE_BIT[hit.feature.type];
    });
    return mask;
  }

  /** The feature types covering a point. */
  featuresAt(x: number, z: number): FeatureType[] {
    const mask = this.coverageMask(x, z);
    return FEATURE_TYPES.filter((t) => (mask & FEATURE_BIT[t]) !== 0);
  }
}
