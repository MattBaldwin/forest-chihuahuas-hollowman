import type { Difficulty, Rarity, TerrainFeatureType, ZoneDef } from '@fch/content';

/** Bump when generation changes, so saves and caches can tell worlds apart. */
export const WORLDGEN_VERSION = 1;

/** The zone fields worldgen reads (a `ZoneDef` from `@fch/content` satisfies this). */
export type ZoneSpec = Pick<
  ZoneDef,
  'ring' | 'innerRadius' | 'outerRadius' | 'difficulty' | 'lootTier' | 'terrain'
> & { id: string };

/** Every terrain feature type, in a fixed order (bit `i` of a coverage mask is type `i`). */
export const FEATURE_TYPES = ['STREAM', 'GULLY', 'RIDGE', 'OUTCROP', 'BOG', 'DEADFALL'] as const;
export type FeatureType = (typeof FEATURE_TYPES)[number];
// Worldgen's list and the content schema's list must be the same set.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const FEATURE_TYPES_MATCH_CONTENT: Same<FeatureType, TerrainFeatureType> = true;

/** A finer label: streams vs rivers, gullies vs ravines. */
export type FeatureKind =
  'STREAM' | 'RIVER' | 'GULLY' | 'RAVINE' | 'RIDGE' | 'OUTCROP' | 'BOG' | 'DEADFALL';

/**
 * Why a feature exists. `BELT` features form closed loops around the camp, so every route
 * outwards must cross them (chokepoints); `SCATTER` features fill the rings; `SINK` is the bog
 * a belt watercourse drains into.
 */
export type FeatureRole = 'BELT' | 'SCATTER' | 'SINK';

/** One vertex of a feature's centre line. Values between vertices are interpolated. */
export interface FeatureVertex {
  x: number;
  z: number;
  /** Distance from the centre line within which the feature shapes the ground (and "covers" it). */
  halfWidth: number;
  /** Half-width of the core: water channel, gully floor, ridge crest, bog pool. */
  core: number;
  /**
   * STREAM: water depth at the centre. GULLY: depth carved. RIDGE, OUTCROP: height raised.
   * BOG: water depth. DEADFALL: 0.
   */
  magnitude: number;
  /** STREAM and BOG: height of the water surface. 0 for other types. */
  level: number;
}

export interface TerrainFeature {
  id: number;
  type: FeatureType;
  kind: FeatureKind;
  role: FeatureRole;
  /** Ring the feature belongs to (1-based). */
  ring: number;
  /** A closed loop joins the last vertex back to the first. */
  closed: boolean;
  points: FeatureVertex[];
  /**
   * STREAM only, one entry per segment (segment i runs from point i to point i + 1, wrapping
   * when closed): signed flow speed in m/s. Positive flows from point i towards point i + 1.
   */
  flow?: number[];
}

/** A stretch of a watercourse that is all shallow (fordable) or all deep. */
export interface WaterSection {
  /** First and last vertex index (inclusive; `to < from` wraps on a closed loop). */
  from: number;
  to: number;
  deep: boolean;
}

/** A ring as laid out in this world (plain data, from the zone content). */
export interface ZoneLayout {
  id: string;
  ring: number;
  innerRadius: number;
  outerRadius: number;
  difficulty: Difficulty;
  lootTier: Rarity;
}

/** Row-major height grid; the same shape as `HeightfieldData` in `@fch/sim`. */
export interface Heightmap {
  rows: number;
  cols: number;
  /** `(rows + 1) × (cols + 1)` heights, index = row × (cols + 1) + col; rows along +Z. */
  heights: Float32Array;
  cellSize: number;
  centerX: number;
  centerZ: number;
}

/** A static collider; the same shape as `StaticPrimitive` in `@fch/sim`. */
export interface WorldPrimitive {
  shape: { type: 'CAPSULE'; halfHeight: number; radius: number };
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number; w: number };
}

/** A fallen log (deadfall): rendered by the client, collided by the sim. */
export interface Log {
  x: number;
  y: number;
  z: number;
  yaw: number;
  length: number;
  radius: number;
  featureId: number;
}

/**
 * A generated world. Plain, structured-cloneable data, so it can be posted to the sim worker.
 * The same seed and zones always give the same world, bit for bit, on every JS engine.
 */
export interface WorldData {
  version: number;
  seed: string;
  /** Playable radius; the ground rises into a steep rim beyond it. */
  radius: number;
  campClearingRadius: number;
  /** Rings, innermost first. */
  zones: ZoneLayout[];
  heightmap: Heightmap;
  features: TerrainFeature[];
  logs: Log[];
}
