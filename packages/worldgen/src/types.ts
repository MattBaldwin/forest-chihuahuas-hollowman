import type {
  Difficulty,
  GroundCoverDef,
  LandmarkDef,
  PoiDef,
  ResourceNodeDef,
  PoiPartDef,
  PoiSlot,
  Rarity,
  TerrainFeatureType,
  TreeKind,
  TreeSpeciesDef,
  ZoneDef,
} from '@fch/content';

/** Bump when generation changes, so saves and caches can tell worlds apart. */
export const WORLDGEN_VERSION = 6;

/**
 * The zone fields worldgen reads (a `ZoneDef` from `@fch/content` satisfies this). Without
 * `vegetation` a zone gets no trees, rocks or undergrowth; without `poiDensity`, no points of
 * interest.
 */
export type ZoneSpec = Pick<
  ZoneDef,
  'ring' | 'innerRadius' | 'outerRadius' | 'difficulty' | 'lootTier' | 'terrain'
> &
  Partial<Pick<ZoneDef, 'vegetation' | 'poiDensity'>> & { id: string };

/** The `tree-species` fields worldgen reads. */
export type TreeSpeciesSpec = Pick<
  TreeSpeciesDef,
  'kind' | 'height' | 'trunkRadius' | 'crown' | 'wetland' | 'perches'
> & { id: string };
/** The `ground-cover` fields worldgen reads. */
export type GroundCoverSpec = Pick<GroundCoverDef, 'class' | 'size' | 'blocker' | 'wetland'> & {
  id: string;
};
/** The `poi` fields worldgen reads. */
export type PoiSpec = Pick<
  PoiDef,
  | 'zones'
  | 'weight'
  | 'minPerRing'
  | 'radius'
  | 'minSpacing'
  | 'setting'
  | 'maxSlope'
  | 'parts'
  | 'uniqueVariants'
  | 'hooks'
> &
  Partial<Pick<PoiDef, 'placement'>> & { id: string };
/** The `poi-part` fields worldgen reads. */
export type PoiPartSpec = Pick<
  PoiPartDef,
  | 'groups'
  | 'slot'
  | 'weight'
  | 'rings'
  | 'placement'
  | 'distance'
  | 'blocker'
  | 'hooks'
  | 'lootRolls'
> & { id: string };
/** The `landmark` fields worldgen reads. */
export type LandmarkSpec = Pick<
  LandmarkDef,
  'zones' | 'count' | 'radius' | 'band' | 'setting' | 'maxSlope' | 'blocker' | 'hooks'
> & { id: string };

/** The `resource-node` fields worldgen reads (#34). */
export type ResourceNodeSpec = Pick<ResourceNodeDef, 'size' | 'zones'> & { id: string };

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
  shape:
    | { type: 'CAPSULE'; halfHeight: number; radius: number }
    | { type: 'CYLINDER'; halfHeight: number; radius: number }
    | { type: 'BOX'; halfExtents: { x: number; y: number; z: number } }
    /** The convex shape round these points: x, y and z in turn, from `position`. */
    | { type: 'HULL'; points: readonly number[] };
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number; w: number };
}

/** A fallen log (deadfall): rendered by the client, collided by the sim. */
export interface Log {
  /** Centre of the log's axis. */
  x: number;
  y: number;
  z: number;
  /** Heading of the axis on the ground: it runs along (cos yaw, ·, sin yaw). */
  yaw: number;
  /**
   * Tilt of the axis above the horizontal, in radians (#243): the end at +(cos yaw, sin yaw)
   * is the higher one when positive. The axis runs along
   * (cos pitch·cos yaw, sin pitch, cos pitch·sin yaw).
   */
  pitch: number;
  /** Length along the (tilted) axis. */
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
  /** Footpaths from the camp clearing out through every ring; kept clear of colliders. */
  trails: Trail[];
  /** Hand-authored set-piece slots (landmark content), placed by seed. */
  landmarks: LandmarkSite[];
  /** Points of interest (poi content), each assembled from parts. */
  pois: PoiSite[];
  /** Every tree, as columns (one entry per tree). */
  trees: TreeSet;
  /** Rocks and undergrowth, as columns. */
  cover: CoverSet;
  /** Dark places: thickets of close-grown evergreens (their trees are in `trees`). */
  thickets: Thicket[];
  /** Upright cylinder obstacles other than trees: big rocks and the solid parts of sites. */
  blockers: Blocker[];
  /**
   * Gatherable resource nodes (#34). A node's id is its index here, which the sim and every
   * client share (they all build this same world from the seed).
   */
  resourceNodes: ResourceNodeSite[];
  /** Solid things of any other shape. The generator makes none; a stamped place may (#315). */
  solids?: WorldPrimitive[];
  /** Ground outside this oval is out of bounds (#315): no one is put there and no path leads there. */
  bounds?: { x: number; z: number; rx: number; rz: number };
}

/** A thicket: `radius` around (x, z) that daylight never reaches (#259). */
export interface Thicket {
  ring: number;
  x: number;
  z: number;
  radius: number;
}

/** A placed resource node: `node` content at (x, y, z), turned by `yaw`, `size` across. */
export interface ResourceNodeSite {
  /** Index in `WorldData.resourceNodes`. */
  id: number;
  /** The `resource-node` content ID. */
  node: string;
  /** Ring it stands in (1-based): yields grow richer further out. */
  ring: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  size: number;
}

/** A footpath: a centre line and a clear width. */
export interface Trail {
  id: number;
  points: { x: number; z: number }[];
  /** Distance from the centre line that stays clear of trees, rocks and sites. */
  halfWidth: number;
}

/** A tagged spot for the Scare Director (and later loot and encounters), in world space. */
export interface SiteHook {
  tag: string;
  x: number;
  y: number;
  z: number;
}

/**
 * One placed part of a point of interest. `yaw` turns the part's model about +Y (three.js
 * `rotation.y`): a point (lx, lz) in the model lands at x + lx·cos(yaw) + lz·sin(yaw),
 * z − lx·sin(yaw) + lz·cos(yaw).
 */
export interface PlacedPart {
  part: string;
  slot: PoiSlot;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Loot rolls rolled for this part (0 if it holds none). */
  loot: number;
}

export interface PoiSite {
  id: number;
  /** The `poi` content ID. */
  poi: string;
  ring: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
  /** The parts it was assembled from, as a stable key (same key = same-looking site). */
  variant: string;
  parts: PlacedPart[];
  hooks: SiteHook[];
  /** A small find beside a trail (#442, `placement: 'TRAILSIDE'`), not one of a ring's sites. */
  trailside?: true;
}

export interface LandmarkSite {
  id: number;
  /** The `landmark` content ID. */
  landmark: string;
  ring: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
  hooks: SiteHook[];
}

/** A perch in a species' own space, as a fraction of tree height (see `tree-species`). */
export interface SpeciesPerch {
  at: readonly [number, number, number];
  tags: readonly string[];
}

/**
 * Every tree in the world, as typed columns (compact to keep in memory and to post to the
 * worker). Tree `i` is `species[speciesIndex[i]]` at (`x[i]`, `y[i]`, `z[i]`), turned by
 * `yaw[i]` like a `PlacedPart`, `height[i]` tall with a trunk `radius[i]` at the base.
 */
export interface TreeSet {
  /** Species content IDs; `speciesIndex` points into this. */
  species: string[];
  kinds: TreeKind[];
  /** Each species' perches. */
  perches: SpeciesPerch[][];
  speciesIndex: Uint8Array;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  yaw: Float32Array;
  height: Float32Array;
  radius: Float32Array;
}

/** Rocks and undergrowth: `kinds[kind[i]]` (a ground-cover ID), `size[i]` across. */
export interface CoverSet {
  kinds: string[];
  kind: Uint8Array;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  yaw: Float32Array;
  size: Float32Array;
}

/** An upright cylinder obstacle standing on the ground at (x, y, z). */
export interface Blocker {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
}
