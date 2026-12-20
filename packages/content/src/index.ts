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
  type ZoneAtmosphere,
  type ZoneDef,
} from './types/zone';
export { default as EnemyTableType, type EnemyTableDef } from './types/enemy-table';
