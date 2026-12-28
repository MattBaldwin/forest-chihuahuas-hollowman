import { detCos, detSin, len2 } from './det-math';
import { FeatureIndex, type FeatureHit } from './feature-index';
import { DEEP_WATER_DEPTH } from './features';
import { sampleHeightmap } from './heightmap';
import { RIM_WIDTH, RingMap } from './layout';
import { SegmentGrid } from './scenery/segments';
import {
  FEATURE_TYPES,
  type FeatureKind,
  type FeatureType,
  type LandmarkSite,
  type PoiSite,
  type WorldData,
  type ZoneLayout,
} from './types';

/** A perch in world space: a spot in a tree's branches where a creature can sit. */
export interface PerchPoint {
  x: number;
  y: number;
  z: number;
  /** Index of the tree (into `world.trees`). */
  tree: number;
  /** Index of the perch in its species' `perches`. */
  perch: number;
  species: string;
  tags: readonly string[];
}

/** Bucket size of the tree grid, in metres. */
const TREE_BUCKET = 16;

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

  private treeGrid: Map<number, number[]> | null = null;
  private trailGrid: SegmentGrid | null = null;

  constructor(world: WorldData) {
    this.world = world;
    this.rings = new RingMap(world.seed, world.zones);
    this.index = new FeatureIndex(world.features, world.radius + RIM_WIDTH + 60);
  }

  private trees(): Map<number, number[]> {
    if (this.treeGrid) return this.treeGrid;
    const grid = new Map<number, number[]>();
    const t = this.world.trees;
    for (let i = 0; i < t.x.length; i++) {
      const key = treeKey(
        Math.floor((t.x[i] as number) / TREE_BUCKET),
        Math.floor((t.z[i] as number) / TREE_BUCKET),
      );
      let list = grid.get(key);
      if (!list) grid.set(key, (list = []));
      list.push(i);
    }
    this.treeGrid = grid;
    return grid;
  }

  /** Indices of the trees whose trunks stand within `radius` of (x, z), nearest first. */
  treesNear(x: number, z: number, radius: number): number[] {
    const t = this.world.trees;
    const grid = this.trees();
    const found: { i: number; d: number }[] = [];
    const x0 = Math.floor((x - radius) / TREE_BUCKET);
    const x1 = Math.floor((x + radius) / TREE_BUCKET);
    const z0 = Math.floor((z - radius) / TREE_BUCKET);
    const z1 = Math.floor((z + radius) / TREE_BUCKET);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (const i of grid.get(treeKey(cx, cz)) ?? []) {
          const d = len2((t.x[i] as number) - x, (t.z[i] as number) - z);
          if (d <= radius) found.push({ i, d });
        }
      }
    }
    return found.sort((a, b) => a.d - b.d || a.i - b.i).map((f) => f.i);
  }

  /** Every perch of tree `tree`, in world space. */
  perchesOf(tree: number): PerchPoint[] {
    const t = this.world.trees;
    const s = t.speciesIndex[tree] as number;
    const h = t.height[tree] as number;
    const yaw = t.yaw[tree] as number;
    const c = detCos(yaw);
    const sn = detSin(yaw);
    return (t.perches[s] ?? []).map((p, perch) => {
      const lx = p.at[0] * h;
      const lz = p.at[2] * h;
      return {
        x: (t.x[tree] as number) + lx * c + lz * sn,
        y: (t.y[tree] as number) + p.at[1] * h,
        z: (t.z[tree] as number) - lx * sn + lz * c,
        tree,
        perch,
        species: t.species[s] as string,
        tags: p.tags,
      };
    });
  }

  /**
   * Perches in the trees around (x, z), nearest tree first: where Needle Crows and the Scare
   * Director put things in the canopy. With `tag`, only perches tagged with it (or untagged).
   */
  perchesNear(x: number, z: number, radius: number, tag?: string): PerchPoint[] {
    const out: PerchPoint[] = [];
    for (const i of this.treesNear(x, z, radius)) {
      for (const p of this.perchesOf(i)) {
        if (!tag || p.tags.length === 0 || p.tags.includes(tag)) out.push(p);
      }
    }
    return out;
  }

  /** Distance from (x, z) to the nearest trail's centre line (Infinity if over 80 m away). */
  trailDistance(x: number, z: number): number {
    this.trailGrid ??= new SegmentGrid(
      this.world.trails.map((t) => t.points),
      80,
    );
    return this.trailGrid.distance(x, z);
  }

  /** On a trail's clear width. */
  onTrail(x: number, z: number): boolean {
    const d = this.trailDistance(x, z);
    return this.world.trails.some((t) => d <= t.halfWidth);
  }

  /** The landmark or point of interest whose footprint contains (x, z), if any. */
  siteAt(x: number, z: number): LandmarkSite | PoiSite | null {
    for (const s of [...this.world.landmarks, ...this.world.pois]) {
      if (len2(s.x - x, s.z - z) <= s.radius) return s;
    }
    return null;
  }

  /** Points of interest whose centres are within `radius` of (x, z), nearest first. */
  poisNear(x: number, z: number, radius: number): PoiSite[] {
    return this.world.pois
      .map((p) => ({ p, d: len2(p.x - x, p.z - z) }))
      .filter((e) => e.d <= radius)
      .sort((a, b) => a.d - b.d || a.p.id - b.p.id)
      .map((e) => e.p);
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
    const b = this.world.bounds;
    if (b && len2((x - b.x) / b.rx, (z - b.z) / b.rz) > 1) return false;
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

function treeKey(cx: number, cz: number): number {
  return (cz + 2048) * 4096 + (cx + 2048);
}
