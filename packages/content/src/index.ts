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
export { default as StopMotionType, type StopMotionDef } from './types/stop-motion';
export { default as PresenceType, type PresenceDef } from './types/presence';
export {
  default as ItemType,
  CATEGORY_EQUIP_SLOTS,
  CHIHUAHUA_EQUIP_SLOTS,
  EQUIP_SLOTS,
  GEAR_TIERS,
  ITEM_CATEGORIES,
  ITEM_STATS,
  PLAYER_EQUIP_SLOTS,
  RESTORABLE_RESOURCES,
  STAT_OPS,
  StatModifier,
  USABLE_BY,
  checkItems,
  isPlayerEquipSlot,
  type ChihuahuaEquipSlot,
  type EquipSlot,
  type GearTier,
  type ItemCategory,
  type ItemDef,
  type ItemStat,
  type ItemUse,
  type PlayerEquipSlot,
  type RestorableResource,
  type StatOp,
  type UsableBy,
  type UseEffect,
} from './types/item';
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
