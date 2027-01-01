/** @fch/sim — Deterministic, render-free ECS simulation. The only place game rules live. */
export {
  buildStaticPhysics,
  createSim,
  initSim,
  MAX_TICKS_PER_STEP,
  MAX_QUEUED_INPUTS,
  PLAYER_FACTION,
  type StaticPhysics,
} from './sim';
export type {
  Sim,
  SimOptions,
  AddPlayerOptions,
  PlayerMotionState,
  CombatantOptions,
  CombatantControl,
  CombatantView,
} from './sim';
export {
  Predictor,
  motionBookkeeping,
  type AuthoritativeMotion,
  type PredictorOptions,
} from './prediction';
export { EventBus } from './events';
export { defaultContent, gearLookup, itemLookup, statItemLookup } from './content';
export type { IntentHandlers, IntentOutcome } from './intents';
export { DEFAULT_INVENTORY, type InventoryConfig } from './inventory/config';
export { DEFAULT_STASH, type StashConfig } from './stash/config';
export { createCampStash, type CampStash } from './stash/stash';
export {
  scenarioStartState,
  startStateForScenario,
  type ScenarioStartOptions,
  type GameStartState,
  type PlayerStartState,
  type StartItems,
  type StartPlaceSpec,
} from './start/start-state';
export { startSpot, type StartSpot, type StaticGround } from './start/start-spot';
export { transferStack, type TransferResult } from './inventory/transfer';
export { DEFAULT_EQUIPMENT, type EquipmentConfig } from './equipment/config';
export { DEFAULT_COMBAT, STAT_LIMITS, type CombatConfig } from './combat/config';
export {
  canBlock,
  combatPhase,
  dodgeTravelled,
  idleCombat,
  moveModifiers,
  msToTicks,
  neutralModifiers,
  stepCombat,
  type CombatMotion,
  type MoveModifiers,
  type ResolvedAttack,
} from './combat/combat';
export { affordableActions, type AffordableActions } from './combat/afford';
export { passableKind, takesRoom, type Body } from './combat/bodies';
export { rebasePush, stepInWanted } from './combat/step-in';
export { mitigate, resolveHit, strikeHeight, sweepStrike, type HitOutcome } from './combat/hits';
export {
  createWeaponLookup,
  effectiveStats,
  resolveAttack,
  type Weapon,
  type WeaponLookup,
} from './combat/weapons';
export {
  PLAYER_SLOT_KINDS,
  cloneEquipment,
  createEquipment,
  equipItem,
  parseSlot,
  unequipItem,
  type EquipmentResult,
  type GearLookup,
  type GearRules,
} from './equipment/equipment';
export {
  DEFAULT_STAT_RULES,
  aggregateStats,
  type CharacterStats,
  type StatItem,
  type StatItemLookup,
  type StatRule,
  type StatRules,
  type StatSource,
} from './equipment/stats';
export { type ModifierSource } from './equipment/actions';
export {
  addItem,
  cloneInventory,
  countItem,
  createInventory,
  findStack,
  moveStack,
  removeItem,
  roomFor,
  splitStack,
  takeFromStack,
  totalWeight,
  type InstanceIdAllocator,
  type InventoryResult,
  type ItemLookup,
  type ItemRules,
} from './inventory/inventory';
export {
  createResourcePools,
  restore,
  type ResourcePool,
  type ResourcePools,
} from './inventory/resources';
export {
  Lobby,
  lateJoinOpen,
  type GameProgress,
  type LobbyRefusal,
  type LobbyResult,
} from './lobby';
export { createComponents, type Components } from './components';
export {
  SYSTEM_STAGES,
  defineSystem,
  sortSystems,
  type SimConfig,
  type SimContext,
  type SimWorld,
  type SystemDef,
  type SystemStage,
} from './systems/types';
export { MOVEMENT_SYSTEMS, SYSTEMS } from './systems';
export {
  DEFAULT_OBSERVATION,
  createObservation,
  observes,
  type Observation,
  type ObservationConfig,
  type Viewer,
} from './observation/observation';
export { TickProfiler, quantile, type SimProfiler, type TickTimingSummary } from './profiling';
export { MAX_INPUT_BACKLOG } from './systems/input';
export {
  PhysicsWorld,
  DEFAULT_CHARACTER,
  GRAVITY,
  type CharacterConfig,
} from './physics/physics-world';
export { initPhysics, isPhysicsReady } from './physics/rapier';
export type { InitPhysicsOptions, RapierWasm } from './physics/rapier';
export {
  FLAT_GROUND,
  axisAngle,
  type HeightfieldData,
  type PrimitiveShape,
  type StaticPrimitive,
  type StaticWorldData,
} from './physics/static-world';
export {
  DEFAULT_MOVEMENT,
  forwardFromYaw,
  rightFromYaw,
  stepMover,
  turnTowards,
  type MovementConfig,
  type MoverResult,
  type MoverState,
} from './movement';
export {
  PhaseClock,
  nextPhase,
  phaseMs,
  type PhaseChangedEvent,
  type PhaseClockState,
  type PhasePace,
  type PhaseSyncEvent,
} from './phase/clock';
export { DEFAULT_INTERACTION, type InteractionConfig } from './interaction/config';
export {
  createInteractions,
  type BeginResult,
  type Channel,
  type InteractionProvider,
  type InteractionRuntime,
  type TargetPlace,
} from './interaction/interaction';
export {
  createResourceNodes,
  rollYield,
  type ResourceNodeView,
  type ResourceNodes,
} from './gathering/resource-nodes';
export { createNodeBodies, nodeBody, type NodeBodies } from './gathering/node-bodies';
export { createWorldItemPickup } from './gathering/world-items';
export { DEFAULT_LOOT, type LootConfig } from './loot/config';
export { createLootRoller, type LootContext, type LootDrop, type LootRoller } from './loot/roll';
export {
  containerSites,
  createLoot,
  type ContainerSite,
  type ContainerView,
  type Loot,
} from './loot/loot';
export {
  Comms,
  createComms,
  pingTypeRules,
  type CommsRefusal,
  type CommsResult,
  type CommsTime,
  type PingOrigin,
  type PingTypeRule,
} from './comms/comms';
export { DEFAULT_COMMS, type CommsConfig } from './comms/config';
export {
  Infiltrator,
  createInfiltrator,
  generateUsername,
  infiltratorArc,
  infiltratorPersona,
  nightsBegun,
  type ChatLine,
  type InfiltratorContext,
  type InfiltratorPersonaRules,
  type InfiltratorState,
  type InfiltratorTurn,
  type TurnSource,
} from './infiltrator/infiltrator';
export { DEFAULT_INFILTRATOR, type InfiltratorConfig } from './infiltrator/config';
export {
  meetsPhraseGroups,
  normalizeForMatch,
  phraseMatcher,
  similarity,
  trigrams,
} from './infiltrator/phrases';
export { TokenBucket } from './comms/token-bucket';
export {
  NO_LIGHT,
  createProgressionActions,
  type LightQuery,
  type ProgressionActions,
  type ProgressionDeps,
} from './progression/actions';
export {
  campUpgradeXp,
  killMultiplier,
  killXp,
  levelForXp,
  perksForLevel,
  poiXp,
  progressionFor,
  recruitmentXp,
  type KillCircumstances,
  type ProgressionRules,
} from './progression/rules';
export { DEFAULT_LIGHT, type LightConfig } from './light/config';
export {
  drainLight,
  isLit,
  lightFrom,
  lightLookup,
  switchLight,
  type LightActions,
  type LightView,
} from './light/lights';
export {
  createEncounters,
  meetableBy,
  pickChihuahua,
  spawnRuleFor,
  wildBody,
  type EncounterDeps,
  type EncounterPlayer,
  type EncounterWorld,
  type Encounters,
  type PickOptions,
} from './chihuahua/encounters';
