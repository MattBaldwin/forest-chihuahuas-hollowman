/** @fch/content — Typed, zod-validated game content definitions. */
export * from './schema/primitives';
export { ref } from './schema/refs';
export * from './registry';
export * from './game-content';
export * from './schema/appearance';
export * from './players';
export { PLANNED_RECIPES, teachableUnlocks } from './planned-recipes';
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
export {
  default as GoreProfileType,
  SEVERABLE_PARTS,
  SeverRule,
  checkGoreFallback,
  checkGoreProfiles,
  goreProfileFor,
  type GoreProfileDef,
  type SeverablePart,
} from './types/gore-profile';
export { default as NameFilterType, rot13, type NameFilterDef } from './types/name-filter';
export {
  default as CombatFeedbackType,
  checkBlowSounds,
  checkCombatFeedback,
  combatFeedbackFor,
  type CombatFeedbackDef,
} from './types/combat-feedback';
export {
  blowSound,
  BLOW_STRENGTHS,
  BODIES,
  STRIKES,
  STRUCK,
  type BlowStrength,
  type Strikes,
  type Struck,
} from './schema/blows';
export * from './appearance-fields';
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
  ItemFire,
  type PlayerEquipSlot,
  type RestorableResource,
  type StatOp,
  type UsableBy,
  type UseEffect,
} from './types/item';
export {
  default as MovesetType,
  AttackMove,
  DamageType,
  movesetMove,
  type MovesetDef,
} from './types/moveset';
export {
  default as ChihuahuaType,
  CHIHUAHUA_ROLES,
  DIALOGUE_CONTEXTS,
  EQUIPMENT_SLOTS_BY_RARITY,
  MAX_LINE_LENGTH,
  MIN_TYPES_PER_RARITY,
  MIN_TYPES_PER_ROLE,
  PENDING_REF_TYPES,
  RECRUITMENT_KINDS,
  SPAWN_CONDITIONS,
  TRIAL_CHALLENGES,
  checkChihuahuas,
  danglingPendingRefs,
  isChihuahuaVoice,
  type ChihuahuaDef,
  type ChihuahuaRole,
  type ChihuahuaStats,
  type Dialogue,
  type Passive,
  type PendingRefType,
  type RecruitmentMethod,
  type SpawnCondition,
  type SpawnRule,
  type TrialChallenge,
} from './types/chihuahua';
export {
  default as ZoneType,
  DEFAULT_DAYLIGHT,
  DIFFICULTIES,
  TERRAIN_FEATURE_TYPES,
  checkZones,
  type Difficulty,
  type TerrainFeatureType,
  type ZoneAtmosphere,
  type ZoneDef,
  type ZoneDaylight,
  type ZoneVegetation,
} from './types/zone';
export { default as EnemyTableType, type EnemyTableDef } from './types/enemy-table';
export { default as ScareType, SCARE_WAITS, type ScareDef, type ScareWait } from './types/scare';
export {
  default as DeathRulesType,
  DEATH_LOSSES,
  type DeathLoss,
  type DeathRulesDef,
} from './types/death-rules';
export {
  default as LootTableType,
  checkLootTables,
  GuaranteedDrop,
  LootEntry,
  ItemEntry,
  TableEntry,
  NothingEntry,
  type LootEntryKind,
  type LootTableDef,
} from './types/loot-table';
export {
  default as ContainerType,
  checkContainers,
  CONTAINER_FORMS,
  ContainerForm,
  type ContainerDef,
} from './types/container';
export {
  default as RecipeType,
  checkRecipes,
  unlockMaterials,
  CRAFTING_STATIONS,
  CraftingStation,
  ChihuahuaRequirement,
  RecipeItem,
  RecipeUnlock,
  type RecipeDef,
} from './types/recipe';
export {
  default as EnemyType,
  EnemyAi,
  LIGHT_RESPONSES,
  LightResponse,
  Perception,
  Thief,
  type EnemyDef,
  type LightResponseKind,
} from './types/enemy';
export {
  default as TreeSpeciesType,
  CROWN_FORMS,
  MAX_HARDWOOD_LEAF_RETENTION,
  TREE_KINDS,
  checkTreeSpecies,
  type CrownForm,
  type LeafShape,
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
export {
  default as StartScenarioType,
  StartPlace,
  StartStack,
  checkStartScenarios,
  type StartScenarioDef,
} from './types/start-scenario';
export * from './schema/scenery';
export * from './schema/placement';
export * from './schema/icon';
export { worldContent, type WorldContent } from './world-content';
export {
  default as SessionPresetType,
  ChihuahuaEncounters,
  CrewTactic,
  EnemySpawns,
  MAX_PHASE_SECONDS,
  PhaseDurations,
  checkSessionPresets,
  cycleSeconds,
  sessionPresetFor,
  sessionSeconds,
  type SessionPresetDef,
} from './types/session-preset';
export { TOOL_KINDS, ToolKind } from './types/item';
export {
  default as ResourceNodeType,
  RESOURCE_NODE_FORMS,
  ResourceTool,
  ResourceYield,
  checkResourceNodes,
  type ResourceNodeDef,
  type ResourceNodeForm,
} from './types/resource-node';
export {
  default as InfiltratorPersonaType,
  checkUsernameSlots,
  type InfiltratorPersonaDef,
} from './types/infiltrator-persona';
export {
  default as InfiltratorArcType,
  checkInfiltratorArcs,
  type InfiltratorArcDef,
  type InfiltratorStageDef,
} from './types/infiltrator-arc';
export { Phrase, meetsPhraseGroups, normalizeForMatch, phraseMatcher } from './phrases';
export {
  default as PingTypeType,
  MAX_PING_LIFETIME_SECONDS,
  MAX_PING_RANGE_METERS,
  PING_ICONS,
  checkPingTypes,
  pingTypesInOrder,
  type PingIcon,
  type PingTypeDef,
} from './types/ping-type';
export {
  default as ProgressionType,
  LevelDef,
  MAX_ENEMY_TIER,
  MAX_LEVEL,
  checkProgressions,
  type ProgressionDef,
} from './types/progression';
export * from './audio';
export {
  default as LightType,
  LightFuel,
  LightLow,
  MAX_LIGHT_RADIUS,
  type LightDef,
} from './types/light';
export { default as CampfireType, CampfireTier, type CampfireDef } from './types/campfire';
export {
  default as MarkSourceType,
  MARK_SOURCE_KINDS,
  type MarkSourceDef,
  type MarkSourceKind,
} from './types/mark-source';
export { default as MarkRulesType, type MarkRulesDef } from './types/mark-rules';
export {
  default as GuideStepType,
  GUIDE_CONTROLS,
  GUIDE_DEEDS,
  GUIDE_SKIPS,
  GUIDE_STATES,
  FIRE_LOW_SECONDS,
  GuideDone,
  GuidePoint,
  MAX_GUIDE_TEXT,
  checkGuideSteps,
  type GuideControl,
  type GuideDeed,
  type GuideSkip,
  type GuideState,
  type GuideStepDef,
} from './types/guide-step';
