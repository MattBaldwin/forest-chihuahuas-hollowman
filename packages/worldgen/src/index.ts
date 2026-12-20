/** @fch/worldgen — Seeded procedural world generation. */
export const PACKAGE_NAME = '@fch/worldgen';
export * from './types';
export { DET_PI, DET_TAU, detCos, detSin } from './det-math';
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
export { sampleHeightmap } from './heightmap';
export { logCollider } from './logs';
export { TerrainQueries, featureBit, type GullySample, type WaterSample } from './queries';
export { coverageGrid, routeVariety, type CoverageGrid, type RouteVariety } from './routes';
export { worldFingerprint } from './hash';
export {
  DEFAULT_CELL_SIZE,
  generateWorld,
  worldColliders,
  type GenerateWorldOptions,
} from './generate';
