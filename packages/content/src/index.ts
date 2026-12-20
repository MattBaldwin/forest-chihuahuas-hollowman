/** @fch/content — Typed, zod-validated game content definitions. */
export * from './schema/primitives';
export { ref } from './schema/refs';
export * from './registry';
export * from './game-content';
export * from './schema/appearance';
export * from './players';
export {
  default as AppearancePresetType,
  type AppearancePresetDef,
} from './types/appearance-preset';
export {
  default as GorePolicyType,
  BLOOD_LEVELS,
  DEATH_TREATMENTS,
  TEEN_LIMITS,
  checkGorePolicies,
  type BloodLevel,
  type DeathTreatment,
  type GorePolicyDef,
} from './types/gore-policy';
export * from './appearance-fields';
export {
  default as ZoneType,
  DIFFICULTIES,
  TERRAIN_FEATURE_TYPES,
  checkZones,
  type Difficulty,
  type TerrainFeatureType,
  type ZoneDef,
  type ZoneVegetation,
} from './types/zone';
export { default as EnemyTableType, type EnemyTableDef } from './types/enemy-table';
export {
  default as TreeSpeciesType,
  CROWN_FORMS,
  MAX_HARDWOOD_LEAF_RETENTION,
  TREE_KINDS,
  checkTreeSpecies,
  type CrownForm,
  type Perch,
  type TreeKind,
  type TreeSpeciesDef,
} from './types/tree-species';
export {
  default as GroundCoverType,
  GROUND_COVER_CLASSES,
  GROUND_COVER_FORMS,
  type GroundCoverClass,
  type GroundCoverDef,
  type GroundCoverForm,
} from './types/ground-cover';
export {
  default as PoiPartType,
  PART_PLACEMENTS,
  POI_SLOTS,
  type PoiPartDef,
  type PoiSlot,
} from './types/poi-part';
export { default as PoiType, type PoiDef } from './types/poi';
export { default as LandmarkType, type LandmarkDef } from './types/landmark';
export * from './schema/scenery';
export * from './schema/placement';
export { worldContent, type WorldContent } from './world-content';
