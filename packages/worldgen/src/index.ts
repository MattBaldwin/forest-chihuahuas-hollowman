/** @fch/worldgen — Seeded procedural world generation. */
export const PACKAGE_NAME = '@fch/worldgen';
export * from './types';
export { DET_PI, DET_TAU, detAtan, detCos, detSin } from './det-math';
export { createNoise, type Noise2D } from './noise';
export { BOUNDARY_WOBBLE, CAMP_CLEARING_RADIUS, RIM_HEIGHT, RIM_WIDTH, RingMap } from './layout';
export {
  DEEP_WATER_DEPTH,
  MIN_HALF_WIDTH,
  RAVINE_DEPTH,
  RING1_ROUTE_FRACTION,
  RIVER_HALF_WIDTH,
  planSections,
  waterSections,
} from './features';
export { FeatureIndex, type FeatureHit } from './feature-index';
export { sampleHeightmap, sampleTerrainMesh } from './heightmap';
export { LOG_MAX_GAP, LOG_SINK, logCollider } from './logs';
export {
  TerrainQueries,
  featureBit,
  type GullySample,
  type PerchPoint,
  type WaterSample,
} from './queries';
export { coverageGrid, routeVariety, type CoverageGrid, type RouteVariety } from './routes';
export { worldFingerprint } from './hash';
export { sameWorldVersion, worldContentHash, worldVersion, type WorldVersion } from './version';
export {
  DEFAULT_CELL_SIZE,
  TRUNK_COLLIDER_HEIGHT,
  blockerCollider,
  emptyCover,
  emptyTrees,
  generateWorld,
  treeCollider,
  worldColliders,
  type GenerateWorldOptions,
} from './generate';
export { POISSON_PACKING, poissonDisc, spacingFor } from './scenery/poisson';
export { SegmentGrid } from './scenery/segments';
export { ROUTE_BINS, binBearing, turn, turnFraction } from './scenery/sites';
export { TRAIL_COUNT, TRAIL_HALF_WIDTH } from './scenery/trails';
export {
  FIND_SERVED,
  FIND_SPACING,
  LANE_HALF_WIDTH,
  LANE_REACH,
  sampleTrail,
  sightLanes,
} from './scenery/trailside';
export { createCarpet, type Carpet, type CarpetPlants, CARPET_CELL } from './scenery/carpet';
export { CLEARING_MARGIN, LANE_COVER_SIZE, TRAIL_MARGIN } from './scenery/vegetation';
export {
  POI_VARIETY,
  poiRoutes,
  poiVariety,
  sceneryFingerprint,
  type PoiVariety,
} from './scenery/variety';
export {
  NODE_CLEARING_MARGIN,
  NODE_MAX_SLOPE,
  NODE_OBSTACLE_GAP,
  scatterResourceNodes,
  type Circle,
  type NodeGround,
  type NodeScatterContext,
} from './scenery/resource-nodes';
export { CAMP_THICKET_REACH, THICKET_GAP, THICKET_TRAIL_REACH } from './scenery/thickets';
export { stampWorld, type WorldStamp } from './stamp';
