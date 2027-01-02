import { COVER_MIN_HEIGHT, COVER_MIN_WIDTH, createScares, type Scares } from './scare/scares';
import { findPath } from './ai/nav/path';
import {
  type StatusEffect,
  DAMAGE_TYPES,
  MAX_PLAYERS,
  PHASES,
  PLAYER_EQUIPMENT_SLOTS,
  SERVER_TICK_HZ,
  sanitizeAppearance,
  type Appearance,
  TICK_MS,
  type CombatAction,
  type CombatPhase,
  type DamageType,
  type EntityKind,
  type EntityId,
  type EntityState,
  type ItemCount,
  type EquipmentState,
  type CharacterStatsState,
  type Intent,
  type InventoryState,
  type GameMode,
  type InputCommand,
  type MovementMode,
  type Phase,
  type ProgressionState,
  type SessionLength,
  type PackState,
  type Party,
  type SimEvent,
  type WorldSnapshot,
} from '@fch/protocol';
import {
  DeathRulesType,
  type DeathRulesDef,
  EnemyTableType,
  ChihuahuaType,
  NameFilterType,
  EnemyType,
  ScareType,
  ItemType,
  ProgressionType,
  CampfireType,
  MarkRulesType,
  SessionPresetType,
  ZoneType,
  sessionPresetFor,
  resolveText,
  type ZoneDef,
  type ContentRegistry,
  type Rarity,
  type ChihuahuaDef,
  type EnemyDef,
  type StatModifier,
} from '@fch/content';
import { createEncounters, wildBody, type EncounterPlayer } from './chihuahua/encounters';
import { checkName, createNameFilter } from './chihuahua/names';
import { DISMISS_BODY_ROOM, createCrew } from './chihuahua/crew';
import {
  createCompanions,
  memberBody,
  type Companions,
  type CrewMember,
  type CrewOwner,
} from './chihuahua/companions';
import { createPartyStore } from './chihuahua/party';
import { createRecruitment } from './chihuahua/recruitment';
import { createRng, type Seed } from '@fch/shared';
import {
  TerrainQueries,
  worldColliders,
  type ResourceNodeSite,
  type WorldData,
  type ZoneLayout,
} from '@fch/worldgen';
import { addComponent, addEntity, createWorld, hasComponent, query, removeEntity } from 'bitecs';
import { DEFAULT_AI, type AiConfig } from './ai/config';
import { createAiRuntime, type AiCounters, type AiStateView } from './ai/runtime';
import { createSpawner } from './ai/spawner';
import { wayOut } from './ai/way-out';
import { createMercy } from './ai/mercy';
import { hostile, isTargetable } from './ai/targets';
import {
  combatPhase,
  idleCombat,
  neutralModifiers,
  stepCombat,
  type CombatMotion,
  type ResolvedAttack,
} from './combat/combat';
import { passableKind, type Body } from './combat/bodies';
import { DEFAULT_COMBAT, type CombatConfig } from './combat/config';
import { createWeaponLookup, resolveAttack } from './combat/weapons';
import { createComponents, setVec3 } from './components';
import { defaultContent, gearLookup, itemLookup, statItemLookup } from './content';
import { createDownedRules } from './downed/downed';
import { createEquipmentActions } from './equipment/actions';
import { PLAYER_SLOT_KINDS } from './equipment/equipment';
import { DEFAULT_EQUIPMENT, type EquipmentConfig } from './equipment/config';
import type { CharacterStats } from './equipment/stats';
import { EventBus } from './events';
import { createNodeBodies } from './gathering/node-bodies';
import { createResourceNodes, type ResourceNodeView } from './gathering/resource-nodes';
import { WORLD_ITEM_RADIUS, createWorldItemPickup } from './gathering/world-items';
import { DEFAULT_INTERACTION, type InteractionConfig } from './interaction/config';
import { createInteractions, type Channel } from './interaction/interaction';
import type { IntentHandlers, IntentOutcome } from './intents';
import { createInventoryActions } from './inventory/actions';
import { DEFAULT_INVENTORY, type InventoryConfig } from './inventory/config';
import { countItem, createInventory, removeItem } from './inventory/inventory';
import { DEFAULT_STASH, type StashConfig } from './stash/config';
import { createCampStash, type CampStash } from './stash/stash';
import { DEFAULT_LOOT, type LootConfig } from './loot/config';
import { containerSites, createLoot, type ContainerSite, type ContainerView } from './loot/loot';
import { createCampfire, fireBars, type CampfireRuntime } from './camp/campfire';
import { createMark, type MarkRuntime } from './mark/mark';
import { createWaves, waveSize, type WaveRuntime } from './mark/waves';
import { createCrafting, DEFAULT_CRAFTING, type CraftingConfig } from './crafting/crafting';
import type { LootContext } from './loot/roll';
import { DEFAULT_LIGHT, type LightConfig } from './light/config';
import { createLightActions, lightLookup, type LightView } from './light/lights';
import { PhaseClock, type PhaseClockState } from './phase/clock';
import { createProgressionActions, type LightQuery } from './progression/actions';
import type { ProgressionRules } from './progression/rules';
import { createResourcePools } from './inventory/resources';
import { crouchedHeight, DEFAULT_MOVEMENT, type MovementConfig } from './movement';
import { DEFAULT_CHARACTER, PhysicsWorld } from './physics/physics-world';
import { initPhysics, type InitPhysicsOptions } from './physics/rapier';
import { FLAT_GROUND, type StaticPrimitive, type StaticWorldData } from './physics/static-world';
import {
  DEFAULT_OBSERVATION,
  createObservation,
  type ObservationConfig,
} from './observation/observation';
import { createStatuses } from './status/status';
import type { SimProfiler } from './profiling';
import { startSpot } from './start/start-spot';
import type { GameStartState, PlayerStartState } from './start/start-state';
import { SYSTEMS } from './systems';
import { fighterStats } from './systems/combat-control';
import {
  sortSystems,
  type SimConfig,
  type SimContext,
  type SimWorld,
  type SystemDef,
} from './systems/types';

/** The most nav cells a scare's way to its player may cost to find (#505). */
const SCARE_PATH_NODES = 6000;

export interface SimOptions {
  seed: Seed;
  /**
   * This game's loot seed (#37): what containers and drops hold. The world seed fixes the world;
   * this one makes each new game's loot differ even in the same world (single player's world is
   * fixed). The host creates one per game and keeps it with the game (`sim.lootSeed`, for saves).
   * Defaults to `seed` (tests, tools).
   */
  lootSeed?: Seed;
  mode: GameMode;
  /** Override the system list (tests). Defaults to every registered system. */
  systems?: readonly SystemDef[];
  /** Prediction only (#331): the living bodies near the player, which it has no entities for. */
  othersAround?: () => readonly Body[];
  /**
   * Where water is too deep to wade (#310). Defaults to `world`'s; prediction, which has no world, is
   * told.
   */
  deepWaterAt?: (x: number, z: number) => boolean;
  /**
   * The generated world (`generateWorld()` from `@fch/worldgen`). Its terrain heightfield and
   * deadfall logs become the static colliders, and `sim.terrain` answers zone, water, flow and
   * gully queries about it.
   */
  world?: WorldData;
  /**
   * Static collision geometry without a generated world (tests, the placeholder arena).
   * Ignored when `world` is given. Defaults to a flat ground at y = 0.
   */
  staticWorld?: StaticWorldData;
  /**
   * `world`'s static colliders, already built by `buildStaticPhysics(world)` (#149): the server
   * builds them a few steps at a time so creating a room never stalls the rooms already ticking.
   * Must have been built from this same `world`. Without it, `createSim` builds them itself.
   */
  staticPhysics?: StaticPhysics;
  /** Override tunable rule numbers (balance, tests). */
  config?: {
    movement?: Partial<MovementConfig>;
    inventory?: Partial<InventoryConfig>;
    equipment?: Partial<EquipmentConfig>;
    combat?: Partial<CombatConfig>;
    interaction?: Partial<InteractionConfig>;
    light?: Partial<LightConfig>;
    /** The shared camp stash (#38). */
    stash?: Partial<StashConfig>;
    /** Loot rarity weights, drop scatter and rotting time (#37). */
    loot?: Partial<LootConfig>;
    crafting?: Partial<CraftingConfig>;
    /** Enemy AI budgets and shared numbers (#44). */
    ai?: Partial<Omit<AiConfig, 'population'>> & { population?: Partial<AiConfig['population']> };
    /** Who is looking at what (#45). */
    observation?: Partial<ObservationConfig>;
  };
  /**
   * The lobby's session length, which picks the multiplayer `session-preset` (default
   * `STANDARD`). Single player always runs its own preset. `setSessionLength` changes it
   * before the first tick.
   */
  sessionLength?: SessionLength;
  /**
   * Gatherable resource nodes (#34). Defaults to `world.resourceNodes` (none without a world);
   * tests pass a few by hand instead of generating a world.
   */
  resourceNodes?: readonly ResourceNodeSite[];
  /**
   * Lootable containers (#37). Defaults to those in `world.pois` (none without a world) when
   * containers are on (`containersOn`); tests pass a few by hand, which turns them on.
   */
  containers?: readonly ContainerSite[];
  /**
   * Whether this game has lootable containers (#37). Defaults to the session preset it starts
   * with (`session-preset.containers`, off in every preset for now); test-kit, dev and test
   * builds turn them on. Off: no container is placed or offered, and none can be searched.
   */
  containersOn?: boolean;
  /**
   * Whether this game has the downed rules (#42): downed, crawl, revive, bleed-out, the death
   * pack and the team wipe. Defaults to the session preset it starts with
   * (`session-preset.downedRules`, off in every preset for now); test-kit, dev and test builds
   * turn them on. Off: a player at 0 health is defeated, cannot move and is struck no more.
   */
  downedRulesOn?: boolean;
  /**
   * Whether a downed player is alone, nobody able to revive them (#42): the short countdown,
   * then camp. Defaults to single player. Only a single-player test start with a scripted
   * teammate sets it false (the sparring ground's `sparTeam`, #397), so a down with a team can
   * be seen without a server.
   */
  downedAlone?: boolean;
  /**
   * Whether this game simulates the camp fire (#52): fuel, a light radius that follows it, the
   * safe zone, `ADD_FUEL` and `RELIGHT_FIRE`. Defaults to the session preset it starts with
   * (`session-preset.campfire`, off in every preset for now); test-kit builds turn it on
   * (`?campfire=on`). Off: there is no fire in the sim, as before #52.
   */
  campfireOn?: boolean;
  /**
   * Whether this game keeps Mark and brings it to camp at night (#51). Defaults to the session
   * preset it starts with (`session-preset.nightWaves`, off in every preset for now); test-kit
   * builds turn it on (`?nightwaves=on`). Waves also need enemy spawning (`enemySpawns`). Off: no
   * Mark, no wave, as before #51.
   */
  nightWavesOn?: boolean;
  /**
   * This many come to camp on every night of this game, however little Mark there is, in place of
   * the content's `mark-rules` `waves.atLeast` (#394: a first game's night is never empty).
   */
  nightWaveAtLeast?: number;
  /**
   * Staged scares (#491): a real enemy lying in wait where a player will come on it, paced per
   * player (`scare/scares.ts`). Off unless asked for (a rough cut). A list keeps only those scares
   * (their ids), to try one by itself.
   */
  scares?: boolean | readonly string[];
  /**
   * In place of both, night by night (#482): `byNight[0]` on night one, the next on night two, the
   * last on every night after, and `halfNightExtra` more join half-way through each night.
   */
  nightWaveLadder?: { readonly byNight: readonly number[]; readonly halfNightExtra: number };
  /**
   * Whether the content's `mark-rules` `waves.packs` come in this game's nights (#486): a pack now
   * and then between the wave's attacks. Default: no.
   */
  nightWavePacks?: boolean;
  /** In place of the content's `mark-rules` `waves.replace` (#482): the killed are replaced. */
  nightWaveReplace?: {
    readonly afterSeconds: readonly [number, number];
    readonly firstNightSlower: number;
    readonly notInLastSeconds: number;
    readonly mostTimes: number;
  };
  /**
   * Whether this game has crafting (#307). Defaults to the session preset it starts with
   * (`session-preset.crafting`). Off: `CRAFT` is refused and no recipe is known or learnt.
   */
  craftingOn?: boolean;
  /** Validated game content. Defaults to every definition in `@fch/content`. */
  content?: ContentRegistry;
  /**
   * Time each system on every tick (#156). Optional and observational: it never changes what a
   * tick does. Without it, `tickOnce()` takes no timings at all.
   */
  profiler?: SimProfiler;
  /**
   * Whether an entity stands in light, for the night XP bonus (#43). Defaults to the light
   * model's own query (#32, `Sim.isInLight`); tests may override it.
   */
  isInLight?: LightQuery;
  /** Override the content's `progression` (XP curve, rewards) for tests. */
  progression?: ProgressionRules;
  /** Override the content's `death-rules` (#42) for tests. */
  deathRules?: DeathRulesDef;
  /**
   * Start the game further along than a new game (#306: test starts; single-player saves, #88):
   * the day and phase, the stash, and each listed player's XP, gear, pack, flashlight charge and
   * place, applied through the normal rules (see `GameStartState`). Players are applied as they
   * join. Throws if the state can't be applied whole (an item that doesn't fit): content
   * validation keeps the shipped scenarios from doing that.
   */
  start?: GameStartState;
  /**
   * Turn creature spawning on or off for this game, whatever the session preset says (#46: test
   * builds turn it on, Test starts → Creatures). Absent: the preset's `enemySpawns.enabled`.
   */
  enemySpawns?: boolean;
  /**
   * This game's spawn clearance and quiet start, in place of the session preset's (#393: the
   * playable build's walkable ground reaches only ~70 m from camp). Absent: the preset's.
   */
  enemySpawnTuning?: {
    campClearRadius?: number;
    graceSeconds?: number;
    visitPlayer?: boolean;
    /**
     * #393: outside NIGHT, a zone enemy that has waited this many seconds at the edge of a burning
     * fire's light near a player inside it loses interest and walks off; and a visitor is sent only
     * to a player outside the fire's light. Absent: they wait.
     */
    dayHoldSeconds?: number;
    /**
     * #393, the first days' pace (outside NIGHT only): at most `perDay` zone enemies set out each
     * day; the next sets out no sooner than `gapSeconds` after the last one is beaten or leaves; and
     * while a player is down every day visitor walks off and none sets out until `downedQuietSeconds`
     * after the last player got up. Absent: no pace beyond the population's.
     */
    dayPace?: { perDay: number; gapSeconds: number; downedQuietSeconds: number };
    /**
     * #393 (playable 7): in place of `graceSeconds`, a new game's first zone enemy sets out
     * `afterSeconds` after a player first has something in the main hand (the first player armed
     * counts), never before `earliestSeconds`, and at `latestSeconds` if nobody is armed by then.
     * Later ones keep `dayPace`. Absent: `graceSeconds`.
     */
    armedGrace?: { afterSeconds: number; earliestSeconds: number; latestSeconds: number };
    /**
     * #393: a player up and inside a burning fire's light gets this much health back a second, up to
     * their maximum: the playable build's one way back from a fight. Absent: none.
     */
    fireHealPerSecond?: number;
  };
  /**
   * Turn wild chihuahua encounters on or off for this game, whatever the session preset says (#64:
   * test builds turn them on, Test starts → Chihuahuas). Absent: the preset's
   * `chihuahuaEncounters.enabled`.
   */
  chihuahuaEncounters?: boolean;
  /**
   * Turn the crew in the world on or off for this game, whatever the session preset says (#465).
   * Absent: the preset's `chihuahuaEncounters.crew.inWorld.enabled`.
   */
  crewInWorld?: boolean;
}

/**
 * Load the physics WASM. Await once per process / worker before calling `createSim()`. The
 * browser client passes the compiled Rapier module (`wasm`, see `initPhysics`).
 */
export function initSim(options: InitPhysicsOptions = {}): Promise<void> {
  return initPhysics(options);
}

/** A physics world with a generated world's static colliders in place (`buildStaticPhysics`). */
export interface StaticPhysics {
  readonly world: WorldData;
  readonly physics: PhysicsWorld;
  /** The terrain queries `sim.terrain` answers from (its feature index takes 20–30 ms to build). */
  readonly terrain: TerrainQueries;
}

/**
 * Build `world`'s terrain queries and static colliders for `createSim({ world, staticPhysics })`,
 * one piece per `next()` (the queries, then one collider each), returning the result when done
 * (#149). The colliders, and their order, are exactly
 * what `createSim` builds itself, so the sim is the same either way. A full world takes 40–70 ms
 * on a server core: the server spreads the steps over event-loop turns so the rooms already on
 * its thread keep ticking. The sim itself never looks at a clock; the caller decides when to yield.
 */
export function* buildStaticPhysics(world: WorldData): Generator<void, StaticPhysics, undefined> {
  const terrain = new TerrainQueries(world);
  yield;
  const physics = new PhysicsWorld(DT);
  yield* physics.addStaticWorldSteps(worldColliders(world));
  return { world, physics, terrain };
}

export interface AddPlayerOptions {
  displayName: string;
  /** How the player looks; `DEFAULT_APPEARANCE` if omitted. Sanitized here (untrusted). */
  appearance?: Appearance;
}

/**
 * Everything that decides how a player moves next tick. Read and written by client-side
 * prediction to rewind the local player to an authoritative state and replay inputs.
 */
export interface PlayerMotionState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Where the player looked as they last walked, until they look elsewhere (`MoverState.viewHeld`). */
  viewHeld?: number | undefined;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  mode: MovementMode;
  stamina: number;
  sinceDrain: number;
  exhausted: boolean;
  /** Buttons of the last applied command (jump edge detection). */
  prevButtons: number;
  /** How far down in a crouch (#333), ticks. Left out: as far as the roof above makes it. */
  low?: number | undefined;
  /** Something low overhead holds them crouched. Only read out: worked out anew every tick. */
  cramped?: boolean;
  /** Seq of the last applied input. */
  lastSeq: number;
  /** The command currently in effect (repeated while no newer one arrives). */
  current: InputCommand | undefined;
  /**
   * The combat state machine (#39): attacking, blocking and dodging change how the player moves.
   * Hits taken (staggers) come from the authority only, so prediction corrects for those.
   */
  combat: CombatMotion;
}

/** A non-player fighter (#39): an enemy, or a training target. Spawned by the server only. */
export interface CombatantOptions {
  /** Snapshot kind; `ENEMY` if omitted. */
  kind?: EntityKind;
  /** Fighters on different sides are hostile. Players are on `PLAYER_FACTION`. */
  faction: string;
  position: { x: number; y: number; z: number };
  yaw?: number;
  healthMax: number;
  /** Stamina pool (blocking and dodging need it). Defaults to the movement config's. */
  staminaMax?: number;
  /** Weapon numbers; anything left out is the unarmed base from the stat rules. */
  stats?: Partial<CharacterStats>;
  /** Moveset content id; the configured unarmed moveset if omitted. */
  moveset?: string;
  /** Flat physical damage reduction. */
  armor?: number;
  /** Fraction of each damage type ignored (1 = immune, negative = weak). */
  resist?: Partial<Record<DamageType, number>>;
  /** Weak to area attacks (#49): a sweep at least `minArcDegrees` wide does `multiplier`×. */
  areaWeakness?: { minArcDegrees: number; multiplier: number };
  /** The hit capsule; a player-sized one if omitted. */
  hitbox?: { radius: number; height: number };
  /** How hard it is to shove aside (#331); 1, a grown person, if omitted. */
  weight?: number;
  /** Players pass through it, and it through them (default false; #331). */
  passable?: boolean;
  /** Tier for kill XP (#43; 1 = easiest). Omit for fighters that give no XP (training targets). */
  xpTier?: number;
  /** The `loot-table` rolled where it falls (#37); omit for fighters that drop nothing. */
  lootTable?: string;
}

/** What a fighter is doing, for tests, tools and adapters. */
export interface CombatantView {
  health: number;
  healthMax: number;
  stamina: number;
  staminaMax: number;
  action: CombatAction;
  phase: CombatPhase;
  faction: string;
}

/** Buttons and movement for a non-player fighter this tick (`INPUT_BUTTON` flags). */
export interface CombatantControl {
  buttons: number;
  moveX?: number;
  moveY?: number;
  /** Facing (radians); also turns the fighter. */
  yaw?: number;
}

/** Mark as tests and tools reach it (#51). */
export type MarkControls = Pick<
  MarkRuntime,
  'of' | 'total' | 'multiplier' | 'angered' | 'zones' | 'tonight' | 'add' | 'set' | 'rules'
>;

/** The camp fire as tests and tools reach it (#52). */
export type CampfireControls = Pick<
  CampfireRuntime,
  'entity' | 'state' | 'zone' | 'setFuel' | 'setLit'
>;

export interface Sim {
  readonly seed: Seed;
  /** This game's loot seed (`SimOptions.lootSeed`, else `seed`). A save keeps it. */
  readonly lootSeed: Seed;
  /** Whether this game has lootable containers (`SimOptions.containersOn`, #37). */
  readonly containersOn: boolean;
  /** Whether this game has the downed rules (`SimOptions.downedRulesOn`, #42). */
  readonly downedRulesOn: boolean;
  /** Whether this game has crafting (`SimOptions.craftingOn`, #307). */
  readonly craftingOn: boolean;
  readonly mode: GameMode;
  /** Number of fixed ticks simulated so far. */
  readonly tick: number;
  /** Sim time in ms (tick × TICK_MS). */
  readonly timeMs: number;
  /** Fraction of a tick left in the accumulator, in [0, 1): the render interpolation alpha. */
  readonly alpha: number;
  readonly events: EventBus;
  readonly physics: PhysicsWorld;
  readonly config: SimConfig;
  /** Queries about the generated world, or null when the sim runs without one. */
  readonly terrain: TerrainQueries | null;
  /** The zone ring at a position, or null without a generated world. */
  zoneAt(position: { x: number; z: number }): ZoneLayout | null;
  /** Ordered names of the systems that run each tick. */
  readonly systemNames: readonly string[];
  /** Advance by wall-clock `dtSeconds`, running as many fixed ticks as fit. Returns ticks run. */
  step(dtSeconds: number): number;
  /** Run exactly one fixed tick. */
  tickOnce(): void;
  /** Queue an input command for a player. Applied in `seq` order, one per tick. */
  applyInput(playerId: string, cmd: InputCommand): void;
  addPlayer(playerId: string, options: AddPlayerOptions): EntityId;
  removePlayer(playerId: string): void;
  /**
   * Change a player's look. `appearance` is untrusted: invalid fields keep their current value.
   * Callers decide when this is allowed (the lobby only allows it before the game starts).
   */
  setPlayerAppearance(playerId: string, appearance: unknown): void;
  /**
   * Mark a player's connection lost or restored. A disconnected player keeps their entity and
   * every component, but stands idle and ignores input. Reconnecting restarts input numbering
   * (the client may be a fresh page), so the next command may have any seq above 0.
   */
  setPlayerConnected(playerId: string, connected: boolean): void;
  isPlayerConnected(playerId: string): boolean;
  hasPlayer(playerId: string): boolean;
  playerEntity(playerId: string): EntityId | undefined;
  /** Last input seq applied for the player (0 if none). */
  lastProcessedInput(playerId: string): number;
  /** The player's full motion state, or undefined if not in the sim. */
  getPlayerMotion(playerId: string): PlayerMotionState | undefined;
  /**
   * The attack the player would start this tick with `buttons` down, or null (#310). Changes
   * nothing: the client draws the first moments of a swing from it before the tick that starts it.
   */
  previewAttack(playerId: string, buttons: number, afterDodge?: boolean): ResolvedAttack | null;
  /** Overwrite the player's motion state (teleports the capsule, drops queued inputs). */
  setPlayerMotion(playerId: string, state: PlayerMotionState): void;
  snapshot(): WorldSnapshot;
  /** The day/night phase now (#29). */
  readonly phase: Phase;
  /** Where the day/night loop is: phase, day, and when the phase started and ends (sim ms). */
  readonly phaseClock: PhaseClockState;
  /**
   * Pick the session's pace from the lobby's session length (ignored in single player, which has
   * its own preset). Only before the first tick: throws once the game is running.
   */
  setSessionLength(sessionLength: SessionLength): void;
  /**
   * Start Day 1 at `phase` instead of `DAY`, at the session's pace (#215: test launches and
   * captures that need the night without waiting for it). Only before the first tick: throws
   * once the game is running.
   */
  setStartPhase(phase: Phase): void;
  /**
   * Every pack lying in the world (#42) as `PACK_CHANGED` (`SYNC`) events, for an arriving
   * player. Not emitted: adapters send them to that client.
   */
  packSync(): SimEvent[];
  /** Every pack lying in the world, where it lies, whose it is and what is in it (#42). */
  getPacks(): PackState[];
  /** The day/night clock as a `PHASE_SYNC` event. Not emitted: adapters send it to a client. */
  phaseSync(): SimEvent;
  /**
   * Apply an in-game intent from a player (untrusted payload). Returns the outcome to send back,
   * or `null` if the sim has no handler for that intent type (lobby intents, future features).
   */
  handleIntent(playerId: string, intent: Intent): IntentOutcome | null;
  /**
   * Server-side grant of items to a player (loot, crafting, tests; never from a client).
   * Returns the units that did not fit. Throws for an unknown player or item.
   */
  giveItem(playerId: string, itemId: string, count: number): number;
  /** A copy of the player's inventory, or undefined if not in the sim. */
  getInventory(playerId: string): InventoryState | undefined;
  /**
   * The player's full inventory as an `INVENTORY_CHANGED` event with reason `SYNC`, addressed
   * to them. Not emitted: adapters send it to that client on join, reconnect or reload.
   */
  inventorySync(playerId: string): SimEvent | undefined;
  /**
   * The shared camp stash (#38): its entity id, where it stands, what it holds, and the
   * all-or-nothing `take` that sim systems (a thief) use. Players change it only by intents.
   */
  readonly stash: Pick<CampStash, 'id' | 'position' | 'get' | 'count' | 'take' | 'put'>;
  /**
   * The whole stash as a public `STASH_CHANGED` event with reason `SYNC`. Not emitted: adapters
   * send it to a client on join, reconnect or reload.
   */
  stashSync(): SimEvent;
  /**
   * The camp fire (#52), when this game simulates it (`SimOptions.campfireOn`): its state, its
   * safe zone, and (tests, tools) its fuel and flame set directly. Undefined: no fire in the sim.
   */
  readonly campfire: CampfireControls | undefined;
  /** The fire as a `CAMPFIRE` event with reason `SYNC`, not emitted (join, reconnect); or none. */
  campfireSync(): SimEvent | undefined;
  /**
   * Mark (#51), when this game keeps it (`SimOptions.nightWavesOn`): each player's Mark, its
   * multiplier, and (tests, tools) setting or raising it. Undefined: no Mark in this game.
   */
  readonly mark: MarkControls | undefined;
  /** The night's wave (#51): kinds still to come and those in the world. Undefined: no waves. */
  readonly waves: Pick<WaveRuntime, 'queued' | 'members'> | undefined;
  /** A player's Mark as a `MARK_CHANGED` with reason `SYNC`, not emitted (join); or none. */
  markSync(playerId: string): SimEvent | undefined;
  /**
   * Jump the day/night clock forward to the start of `phase` (tests, tools), through every phase
   * on the way, each announced (`PHASE_CHANGED`) as if its time had come.
   */
  skipToPhase(phase: Phase): void;
  /** A copy of the player's equipment, or undefined if not in the sim. */
  getEquipment(playerId: string): EquipmentState | undefined;
  /** A copy of the player's stats after equipment, or undefined if not in the sim. */
  getStats(playerId: string): CharacterStats | undefined;
  /**
   * The player's full equipment and stats as an `EQUIPMENT_CHANGED` event with reason `SYNC`,
   * addressed to them. Not emitted: adapters send it on join, reconnect or reload.
   */
  equipmentSync(playerId: string): SimEvent | undefined;
  /**
   * Make the player's equipment exactly `equipment` (no inventory change, no event). Only for
   * client-side prediction, which mirrors what the authority sent in `EQUIPMENT_CHANGED` so the
   * predicted player moves and fights with the same stats and weapon. `stats` (from the same
   * event) replace the recomputed ones, so modifier sources the predictor lacks still count.
   */
  mirrorEquipment(playerId: string, equipment: EquipmentState, stats?: CharacterStatsState): void;
  /**
   * Take exactly these resource nodes for used up: their bodies go, all others stand (#483). Only
   * for client-side prediction, which mirrors `RESOURCE_NODES_CHANGED`.
   */
  mirrorSpentNodes(spent: ReadonlySet<number>): void;
  /**
   * Make the player's light shine or not (no charge spent, no event). Only for client-side
   * prediction, as `mirrorEquipment`: a light that is on changes how its holder turns (ADR 0092).
   */
  mirrorLight(playerId: string, on: boolean): void;
  /** Spawn a non-player fighter (server side: enemies, tests). Returns its entity id. */
  spawnCombatant(options: CombatantOptions): EntityId;
  /** Remove a fighter spawned with `spawnCombatant`. */
  despawnCombatant(entityId: EntityId): void;
  /** Set a non-player fighter's buttons and movement (AI). Held until changed. */
  setCombatantControl(entityId: EntityId, control: CombatantControl): void;
  /** A fighter's combat state, or undefined if the entity does not fight. */
  getCombatant(entityId: EntityId): CombatantView | undefined;
  /**
   * Every depleted resource node as a full `RESOURCE_NODES_CHANGED` event (#34). Public state,
   * not emitted: adapters send it to a client on join, reconnect or reload.
   */
  resourceNodeSync(): SimEvent;
  /** A resource node's state by id, or undefined (tests, tools). */
  getResourceNode(nodeId: number): ResourceNodeView | undefined;
  /**
   * Every searched container as a full `CONTAINERS_CHANGED` event (#37). Public state, not
   * emitted: adapters send it to a client on join, reconnect or reload.
   */
  containerSync(): SimEvent;
  /** A container's state by id, or undefined (tests, tools). */
  getContainer(containerId: number): ContainerView | undefined;
  /** The loot context at a point now: ring, zone, phase, firelight, Mark (#37). */
  lootContextAt(position: { x: number; y: number; z: number }): LootContext;
  /**
   * One roll of a `loot-table` in `context` with a stream of its own (crafting, rewards, tests).
   * Gives nothing to anyone: the caller decides where the items go.
   */
  rollLoot(tableId: string, context: LootContext, seedLabel: string): ItemCount[];
  /** Roll `tableId` at a point and spill the finds there as world items that rot away (#37). */
  dropLoot(tableId: string, position: { x: number; y: number; z: number }): ItemCount[];
  /** The player's interaction channel in progress, or undefined (tests, tools). */
  getInteraction(playerId: string): Channel | undefined;
  /** A player's XP and level (#43), or undefined if not in the sim. */
  getProgression(playerId: string): ProgressionState | undefined;
  /**
   * The player's whole progression as an `XP_CHANGED` event with source `SYNC`, addressed to
   * them. Not emitted: adapters send it on join, reconnect or reload.
   */
  progressionSync(playerId: string): SimEvent | undefined;
  /**
   * XP hook for point-of-interest discovery (#43): the player reached `poiKey` (a stable id from
   * worldgen). Awards XP the first time per player only. Returns the XP awarded.
   */
  discoverPoi(playerId: string, poiKey: string): number;
  /** XP hook for recruitment (#43): the player recruited a chihuahua of `rarity`. */
  awardRecruitment(playerId: string, rarity: Rarity): number;
  /** XP hook for camp upgrades (#43): the shared camp reached `tier`; every player gains XP. */
  awardCampUpgrade(tier: number): number;
  /** An entity's light (#32), or undefined if it has none. */
  getLight(entityId: EntityId): LightView | undefined;
  /**
   * Give an entity a light of kind `sourceId` (a `light` content id), replacing any it had
   * (server side: the campfire, a placed lantern). Throws for an unknown id.
   */
  attachLight(entityId: EntityId, sourceId: string): void;
  /** The light level (0–1) at a point (#32): the sky's for the phase plus every lit source. */
  lightLevelAt(position: { x: number; y: number; z: number }): number;
  /** Whether an entity stands in light (#32; its own flashlight beam does not count). */
  isInLight(entityId: EntityId): boolean;
  /**
   * The player's light as a `LIGHT_CHANGED` event with reason `SYNC`, addressed to them (charge
   * for the HUD). Not emitted: adapters send it on join, reconnect or reload.
   */
  lightSync(playerId: string): SimEvent | undefined;
  /** The recipes a player knows (#307), sorted; empty with crafting off. */
  knownRecipes(playerId: string): string[];
  /**
   * The player's known recipes as a full `RECIPES_KNOWN` event, addressed to them. Not emitted:
   * adapters send it on join, reconnect or reload. Undefined with crafting off.
   */
  recipesSync(playerId: string): SimEvent | undefined;
  /**
   * Where the campfire, the crafting station of `CAMPFIRE` recipes, burns and its radius (#307),
   * metres: for test spawns and hints. The sim measures reach from it.
   */
  readonly craftingStation: Readonly<{ x: number; z: number; radius: number }>;
  /**
   * Spawn an enemy of `enemy` content id standing at (x, z) (on the ground unless `y` is given),
   * with its AI (#44). Returns its entity id. Throws for an unknown id.
   */
  spawnEnemy(enemyId: string, at: { x: number; y?: number; z: number }, yaw?: number): EntityId;
  /**
   * Spawn a wild chihuahua of `chihuahua` content id at (x, z), owned by no player (#64: tests and
   * tools; encounters spawn their own). Its body is the preset's `chihuahuaEncounters.body` with
   * the type's stats. Throws for an unknown id.
   */
  spawnWildChihuahua(
    chihuahuaId: string,
    at: { x: number; y?: number; z: number },
    yaw?: number,
  ): EntityId;
  /** The chihuahua type a wild chihuahua is (#64), or undefined for anything else. */
  wildChihuahua(eid: EntityId): string | undefined;
  /**
   * The crew in the world (#465): each member's body, its owner's `playerId` and its `instanceId`,
   * in owner and party order. Empty while `crew.inWorld` is off.
   */
  crewBodies(): readonly CrewMember[];
  /** `playerId`'s party of recruited chihuahuas (#64), a copy. */
  getParty(playerId: string): Party;
  /**
   * Mark `playerId`'s member `instanceId` taken or given back (#458; #71 decides when). Its passive
   * stops or starts counting in the same tick. Returns whether that changed anything.
   */
  setPartyMemberTaken(playerId: string, instanceId: string, taken: boolean): boolean;
  /** `playerId`'s whole party as a `PARTY_CHANGED` `SYNC`, addressed to them, not emitted. */
  partySync(playerId: string): SimEvent;
  /** Every wild chihuahua's type, as a full `WILD_CHIHUAHUAS` for a joining client, not emitted. */
  wildChihuahuaSync(): SimEvent;
  /** Every enemy's content ID, as a full `ENEMIES` for a joining client (#49), not emitted. */
  enemySync(): SimEvent;
  /** The crew in the world, as a full `CREW_MEMBERS` for a joining client (#465), not emitted. */
  crewSync(): SimEvent;
  /** The recruitment trial `playerId` is in (#64), if any. */
  recruitmentTrial(
    playerId: string,
  ): { dog: EntityId; challenge: string; progress: number } | undefined;
  /**
   * A wild chihuahua growls at `by`: back off within the preset's `warnSeconds` or it bites (#64: a
   * wrong offer). Ignored for anything else, or one already provoked, warning or yielding.
   */
  warnCreature(eid: EntityId, by: EntityId): void;
  /** A noise enemies can hear, made by `source` or by nothing (a lure, #41). */
  emitNoise(at: { x: number; y: number; z: number }, radius: number, source?: EntityId): void;
  /** An AI enemy's state of mind (tests, tools), or undefined. */
  getAi(entityId: EntityId): AiStateView | undefined;
  /**
   * Track who looks at an entity (#45; the Scare Director and stalkers): from the next tick,
   * `observedBy` lists the players observing it. `range` caps how far it is seen (metres; the
   * observation range if absent), `height` is its centre above its origin (metres).
   */
  observe(
    entityId: EntityId,
    o: { range?: number; height: number; radius?: number; top?: number },
  ): void;
  /** The players (ids, sorted) observing an entity as of this tick; empty if none or untracked. */
  observedBy(entityId: EntityId): string[];
  /** Observation cost this tick: viewer–entity pairs after the grid cull, and rays cast (#45, #48). */
  observationCost(): { pairs: number; rays: number };
  /**
   * Put a status effect on an entity for `seconds` (#48; `REVEALED`: the Scout's reveal, #67).
   * An entity that is already under it keeps whichever end is later.
   */
  applyStatus(entityId: EntityId, status: StatusEffect, seconds: number): void;
  /** Whether an entity is under a status effect this tick. */
  hasStatus(entityId: EntityId, status: StatusEffect): boolean;
  /** The AI's work in the last tick, and how much nav grid it has built (cost reports). */
  aiCost(): AiCounters & { enemies: number; navChunks: number };
  /**
   * Build the AI's walkable grid around camp, one chunk per `next()`, returning how many chunks it
   * built (#377). Loaders drive it before the first tick, so the first enemies' tick builds none;
   * the grid stays lazy beyond. It reaches the night wave's farthest spawn plus
   * `navPrebuildMargin`, and builds nothing in a game where no creature the AI drives can come
   * (no enemy spawns, night wave or wild chihuahuas). The same chunks
   * would be built lazily otherwise: the sim is the same either way.
   */
  prebuildNav(): Generator<void, number, undefined>;
  /** Free the physics world. The sim must not be used afterwards. */
  dispose(): void;
}

/** The side every player (and, later, their chihuahuas) fights on. */
export const PLAYER_FACTION = 'PLAYERS';

/** Players' hit capsule: the character controller's. */
const PLAYER_HITBOX = {
  radius: DEFAULT_CHARACTER.radius,
  height: 2 * (DEFAULT_CHARACTER.halfHeight + DEFAULT_CHARACTER.radius),
};

/** A copy (its `attack` is never mutated, so it can be shared). */
function copyCombat(c: CombatMotion): CombatMotion {
  return { ...c };
}

/** Never run more than this many ticks in one `step()` (avoid a spiral of death after a stall). */
export const MAX_TICKS_PER_STEP = 5;
/** Inputs buffered beyond this per player are dropped (oldest first). */
export const MAX_QUEUED_INPUTS = 32;

const DT = 1 / SERVER_TICK_HZ;

export function createSim(options: SimOptions): Sim {
  const c = createComponents();
  const { Kind, Player, PlayerInput, Transform, Velocity, CharacterBody, Look, Mover, Stamina } = c;
  const { Inventory, Equipment, WorldItem } = c;
  const { Health, DamageResistance, Combat, Hitbox, CombatProfile, CombatControl } = c;
  /** Components every fighter has (players add theirs to `PLAYER_COMPONENTS`). */
  const FIGHTER_COMPONENTS = [Health, DamageResistance, Combat, Hitbox, Stamina];
  const PLAYER_COMPONENTS = [
    Kind,
    Transform,
    Velocity,
    Player,
    PlayerInput,
    CharacterBody,
    Look,
    Mover,
    Stamina,
    Inventory,
    Equipment,
    Health,
    DamageResistance,
    Combat,
    Hitbox,
    c.Progression,
    c.LightSource,
  ];
  const world: SimWorld = createWorld({ c });
  const events = new EventBus();
  const content = options.content ?? defaultContent();
  const presets = content.all(SessionPresetType);
  // Fixed when the game is made, like containers: every multiplayer preset agrees on it.
  const downedRulesOn =
    options.downedRulesOn ??
    sessionPresetFor(presets, options.mode, options.sessionLength ?? 'STANDARD').downedRules;
  const movement = { ...DEFAULT_MOVEMENT, ...options.config?.movement };
  const config: SimConfig = {
    movement,
    inventory: { ...DEFAULT_INVENTORY, ...options.config?.inventory },
    equipment: {
      ...DEFAULT_EQUIPMENT,
      statRules: {
        ...DEFAULT_EQUIPMENT.statRules,
        STAMINA_MAX: { base: movement.staminaMax, source: 'SUM' },
      },
      ...options.config?.equipment,
    },
    combat: {
      ...DEFAULT_COMBAT,
      ...options.config?.combat,
      // Without the downed rules a defeated player cannot move, as before #42.
      ...(downedRulesOn ? {} : { downedMoveFactor: 0 }),
    },
    interaction: { ...DEFAULT_INTERACTION, ...options.config?.interaction },
  };
  // The preset in force (the lobby can change it before the first tick).
  let preset = sessionPresetFor(presets, options.mode, options.sessionLength ?? 'STANDARD');
  const clock = new PhaseClock(preset);
  // Where the clock starts (a test start or a save: #306). Every reset before the first tick keeps it.
  const startDay = options.start?.day ?? 1;
  let startPhase: Phase = options.start?.phase ?? 'DAY';
  if (options.start) clock.reset(clock.currentPace, 0, startPhase, startDay);
  const rootRng = createRng(options.seed);
  const prebuilt = options.staticPhysics;
  if (prebuilt && prebuilt.world !== options.world) {
    throw new Error('createSim: staticPhysics was built from another world');
  }
  const physics = prebuilt?.physics ?? new PhysicsWorld(DT);
  const weapons = createWeaponLookup(
    content,
    config.combat.unarmedMoveset,
    config.equipment.statRules.ATTACK_SPEED.base,
    config.combat.bareHandsMoveset,
  );
  const terrain = prebuilt?.terrain ?? (options.world ? new TerrainQueries(options.world) : null);
  const deepWaterAt =
    options.deepWaterAt ?? ((x: number, z: number) => terrain?.waterAt(x, z)?.deep ?? false);
  const staticData = options.world
    ? worldColliders(options.world)
    : (options.staticWorld ?? FLAT_GROUND);
  if (!prebuilt) physics.addStaticWorld(staticData);
  const nodeSites = options.resourceNodes ?? options.world?.resourceNodes ?? [];
  const nodeBodies = createNodeBodies(physics, nodeSites, content);
  physics.step(); // build the query pipeline so spawn raycasts see static geometry
  const systems = sortSystems(options.systems ?? SYSTEMS);
  const runners = systems.map((s) =>
    s.setup({ rng: rootRng.fork(`system:${s.name}`), world, physics }),
  );
  const players = new Map<string, EntityId>();
  const inputQueues = new Map<number, InputCommand[]>();
  let tick = 0;
  let nextInstanceId = 1;
  const lightConfig: LightConfig = { ...DEFAULT_LIGHT, ...options.config?.light };
  const lights = lightLookup(content);
  const light = createLightActions({
    world,
    c,
    events,
    tick: () => tick,
    phase: () => clock.state.phase,
    lights,
    config: lightConfig,
    ticksPerSecond: SERVER_TICK_HZ,
  });
  // Line of sight through static scenery (trunks, rocks, the ground) for who sees what (#45).
  const staticClear = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const d = Math.hypot(dx, dy, dz);
    return d < 1e-6 || physics.castStaticRay(ax, ay, az, dx / d, dy / d, dz / d, d) === null;
  };
  const observation = createObservation({
    world,
    c,
    config: { ...DEFAULT_OBSERVATION, ...options.config?.observation },
    clear: staticClear,
    lightAt: (p) => light.levelAt(p, undefined, staticClear),
  });
  const aiOptions = options.config?.ai;
  const statuses = createStatuses(c, () => tick, DT);
  // Made below, once the light and the pack exist; the AI reads its zone only while running.
  let campfire: CampfireRuntime | undefined;
  // The crew keeps its owner's pace (#465): the last tick each player landed a blow on a foe or
  // parried one.
  const paceOpenedAt = new Map<number, number>();
  /** The opening each player's crew last bit on: one bite an opening. */
  const paceSpentOn = new Map<number, { on: number; bites: number; at: number }>();
  /** Since when each player has had a foe on them with no opening; and openings that came alone. */
  const paceFoughtSince = new Map<number, number>();
  const paceUnopened = new Map<number, number>();
  const foes = (a: number, b: number) =>
    Combat.faction[a] !== undefined &&
    Combat.faction[b] !== undefined &&
    Combat.faction[a] !== Combat.faction[b];
  const opensPace = (player: number, other: number | null) => {
    if (other === null || Player.connected[player] === undefined || !foes(player, other)) return;
    paceOpenedAt.set(player, tick);
  };
  // A blow its owner lands opens a bite; one they take does not (their crew springs to their
  // defence instead, without damage: the AI's `defend`).
  events.on('ENTITY_DAMAGED', (e) => opensPace(e.sourceId ?? -1, e.entityId));
  events.on('ATTACK_PARRIED', (e) => opensPace(e.entityId, e.sourceId));
  // Kinds of enemy this game has shown (#491: the first one), and how many of each: a staged one
  // taken away unseen is not counted (#505: it may be put ahead again, still the first).
  const kindsMet = new Map<string, number>();
  // Staged scares (#491), once made: told when one bursts, asked which kinds it holds back.
  let scaresNow: Scares | null = null;
  const ai = createAiRuntime({
    scareBurst: (eid, scareId, player, distance) => {
      scaresNow?.burst(scareId);
      events.emit({
        type: 'SCARE_BURST',
        tick,
        scareId,
        entityId: eid,
        playerId: player,
        distance: Math.round(distance * 100) / 100,
      });
    },
    crewPace: (leader, fought) => {
      const rules = preset.chihuahuaEncounters.crew.inWorld;
      const window = rules.biteWindowSeconds;
      // A foe on its owner and no opening for a while: one opens by itself, for one bite.
      const last = paceOpenedAt.get(leader);
      if (!fought) paceFoughtSince.delete(leader);
      else if (!paceFoughtSince.has(leader)) paceFoughtSince.set(leader, tick);
      const since = Math.max(last ?? -1, paceFoughtSince.get(leader) ?? tick);
      if (
        fought &&
        rules.biteUnopenedSeconds > 0 &&
        tick - since >= Math.round(rules.biteUnopenedSeconds / DT)
      ) {
        paceOpenedAt.set(leader, tick);
        paceUnopened.set(leader, tick);
      }
      const opened = paceOpenedAt.get(leader);
      // No limit, or its owner down: every tick is an opening (it bites as it can).
      if (window <= 0 || !!downed?.isDowned(leader)) {
        return { bites: true, openedAt: tick, feintsPerSecond: rules.feintsPerSecondHeld };
      }
      const bites =
        opened !== undefined &&
        tick - opened <= Math.round(window / DT) &&
        !(
          paceSpentOn.get(leader)?.on === opened &&
          (paceSpentOn.get(leader)?.bites ?? 0) >=
            (paceUnopened.get(leader) === opened ? 1 : rules.bitesPerOpening)
        ) &&
        // Its bites come apart, not in one rush.
        !(
          paceSpentOn.get(leader)?.on === opened &&
          tick - (paceSpentOn.get(leader)?.at ?? -Infinity) < Math.round(rules.biteGapSeconds / DT)
        );
      return { bites, openedAt: opened ?? -1, feintsPerSecond: rules.feintsPerSecondHeld };
    },
    spendCrewPace: (leader, openedAt) => {
      const spent = paceSpentOn.get(leader);
      paceSpentOn.set(leader, {
        on: openedAt,
        bites: spent?.on === openedAt ? spent.bites + 1 : 1,
        at: tick,
      });
    },
    world,
    c,
    observation,
    statuses,
    physics,
    events,
    light,
    ground: terrain,
    ...(terrain ? { perches: (x, z, r, tag) => terrain.perchesNear(x, z, r, tag) } : {}),
    fireZone: () => campfire?.zone() ?? null,
    fireRing: () => campfire?.ring() ?? null,
    foesPreferOwnerWithin: preset.chihuahuaEncounters.crew.inWorld.foesPreferOwnerWithin,
    foesOnOwnerAtLeast: preset.chihuahuaEncounters.crew.inWorld.foesOnOwnerAtLeast,
    fireStrikers: (x, z) => {
      if (!campfire) return null;
      const f = campfire.state();
      // By it, or on the run from it.
      return Math.hypot(x - f.x, z - f.z) < 2 * f.fullRadius ? campfire.strikers() : null;
    },
    primitives: staticData.primitives ?? [],
    rng: rootRng.fork('ai'),
    config: {
      ...DEFAULT_AI,
      ...aiOptions,
      population: { ...DEFAULT_AI.population, ...aiOptions?.population },
    },
    dt: DT,
    phase: () => clock.state.phase,
    strikeReach: (eid) =>
      (CombatProfile.stats[eid]?.REACH ?? 0) +
      weapons.forMoveset(
        CombatProfile.moveset[eid] as string,
        CombatProfile.attackSpeed[eid] as number,
      ).moveset.hitRadius,
    // The camp stash is the cache thieves raid (#50). `stash` and `inventory` are made below;
    // the AI only calls these once the sim is running.
    caches: {
      list: () => [
        {
          id: stash.id,
          at: stash.position,
          radius: options.config?.stash?.radius ?? DEFAULT_STASH.radius,
        },
      ],
      contents: () =>
        stash
          .get()
          .slots.filter((slot) => slot !== null)
          .map((slot) => slot.itemId),
      take: (_cache, itemId) => stash.take(itemId, 1),
      drop: (at, itemId) =>
        inventory.spawnAt(
          { x: at.x, y: physics.groundHeightAt(at.x, at.z) ?? at.y, z: at.z, yaw: 0 },
          itemId,
          1,
        ),
    },
    // A thief that got away is gone (#50).
    depart: (eid) => {
      spawnedByZone.delete(eid);
      sim.despawnCombatant(eid);
    },
  });
  const inventory = createInventoryActions({
    world,
    c,
    events,
    tick: () => tick,
    content,
    items: itemLookup(content),
    pools: { ...createResourcePools(c), LIGHT_CHARGE: light.chargePool },
    nextInstanceId: () => nextInstanceId++,
  });
  const progressionDef = content.all(ProgressionType)[0];
  const progressionRules = options.progression ?? progressionDef;
  if (!progressionRules) throw new Error('createSim: the content has no progression');
  // Made below, once the AI and the world are known; kills and finds read it only while running.
  let mark: MarkRuntime | undefined;
  let waves: WaveRuntime | undefined;
  const progression = createProgressionActions({
    c,
    events,
    tick: () => tick,
    rules: progressionRules,
    isInLight: options.isInLight ?? light.isInLight,
    markMultiplier: (eid) => mark?.multiplier(eid) ?? 1,
    levelChanged: (eid) => equipment.refreshStats(eid),
  });
  /** The crew's passives for an entity (#458): none until the party exists, further down. */
  let crewModifiers: (eid: number) => readonly StatModifier[] = () => [];
  let crewMembers: Companions | null = null;
  const equipment = createEquipmentActions({
    c,
    events,
    tick: () => tick,
    gear: gearLookup(content),
    statItems: statItemLookup(content),
    statRules: config.equipment.statRules,
    nextInstanceId: () => nextInstanceId++,
    inventoryChanged: (eid, reason) => inventory.announce(eid, reason),
    // Perks, then the crew's passives (#458; set once the party exists, below).
    modifierSources: [(eid) => progression.perks(eid), (eid) => crewModifiers(eid)],
  });
  const interactions = createInteractions({
    c,
    events,
    tick: () => tick,
    config: config.interaction,
  });
  const resourceNodes = createResourceNodes({
    sites: nodeSites,
    bodies: nodeBodies,
    content,
    events,
    tick: () => tick,
    rng: rootRng.fork('resource-nodes'),
    mainHand: (eid) => equipment.get(eid)?.MAIN_HAND?.itemId,
    grant: (eid, items) => inventory.grant(eid, items),
    owner: (eid) => c.Player.playerId[eid],
  });
  interactions.register(resourceNodes);
  interactions.register(
    createWorldItemPickup({
      c,
      events,
      tick: () => tick,
      inventory,
      seconds: config.interaction.pickupSeconds,
    }),
  );
  const stash = createCampStash({
    world,
    c,
    events,
    tick: () => tick,
    items: itemLookup(content),
    nextInstanceId: () => nextInstanceId++,
    inventory,
    config: { ...DEFAULT_STASH, ...options.config?.stash },
    reach: config.interaction.reach + config.interaction.reachSlack,
    groundAt: (x, z) => physics.groundHeightAt(x, z) ?? 0,
  });
  interactions.register(stash.provider);
  /**
   * What every player starts out with, joining or respawned at camp (#42): today, the player's
   * light (the flashlight) at full charge, switched as content says. One place, so a respawn
   * can never give back less than a new game.
   */
  const startOut = (eid: number): void => {
    if (lights.has(lightConfig.playerLight)) light.attach(eid, lightConfig.playerLight);
  };
  const deathRules = options.deathRules ?? content.all(DeathRulesType)[0];
  if (!deathRules) throw new Error('createSim: the content has no death-rules');
  /**
   * Where a player stands up at camp, by join order (#393): the first free spot 2 to 3.5 m from
   * the camp's centre (the fire), starting at their own angle, clear of anything static and out of water, whatever
   * this world puts in its camp. In an open camp that is the old 2 m ring. Nothing free: the ring.
   */
  const campSpot = (slot: number): { x: number; y: number; z: number } => {
    const start = (slot / MAX_PLAYERS) * Math.PI * 2;
    // The camp's centre, where the fire stands in every shipped world.
    const fire = { x: 0, z: 0 };
    for (const r of [2, 2.5, 3, 3.5]) {
      for (let k = 0; k < 16; k++) {
        const a = start + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
        const x = fire.x + Math.cos(a) * r;
        const z = fire.z + Math.sin(a) * r;
        const ground = physics.groundHeightAt(x, z);
        if (ground === null) continue;
        if (terrain && terrain.waterDepthAt(x, z) > 0) continue;
        const feet = { x, y: ground + 0.05, z };
        if (!physics.cramped(feet, 0.3)) return feet;
      }
    }
    const x = fire.x + Math.cos(start) * 2;
    const z = fire.z + Math.sin(start) * 2;
    return { x, y: (physics.groundHeightAt(x, z) ?? 0) + 0.05, z };
  };
  const downed = downedRulesOn
    ? createDownedRules({
        world,
        c,
        events,
        tick: () => tick,
        nowMs: () => tick * TICK_MS,
        alone: options.downedAlone ?? options.mode === 'SINGLE_PLAYER',
        rules: deathRules,
        clock,
        inventory,
        equipment,
        packSeconds: config.interaction.pickupSeconds,
        startOut,
        players: () => players.values(),
        respawnPoint: (eid) => campSpot(Math.max(0, [...players.values()].indexOf(eid))),
        place: (eid, feet) => {
          setVec3(Transform, eid, feet.x, feet.y, feet.z);
          physics.setCharacterPosition(eid, feet);
        },
        groundAt: (x, z) => physics.groundHeightAt(x, z),
        ...(terrain ? { waterDepthAt: (x: number, z: number) => terrain.waterDepthAt(x, z) } : {}),
      })
    : undefined;
  if (downed) {
    interactions.register(downed.reviveProvider);
    interactions.register(downed.packProvider);
  }
  const lootSeed = options.lootSeed ?? options.seed;
  // Its own root: loot depends on the game's loot seed, never on the world or other systems.
  const lootRng = createRng(lootSeed).fork('loot');
  // Fixed when the game is made: every multiplayer preset agrees on it (a content rule), so the
  // lobby's session length never changes it.
  const containersOn =
    options.containersOn ??
    (options.containers !== undefined ||
      sessionPresetFor(presets, options.mode, options.sessionLength ?? 'STANDARD').containers);
  const loot = createLoot({
    markMultiplier: (eid) => mark?.multiplier(eid) ?? 1,
    c,
    events,
    tick: () => tick,
    content,
    config: { ...DEFAULT_LOOT, ...options.config?.loot },
    sites: containersOn
      ? (options.containers ?? containerSites(options.world?.pois ?? [], content))
      : [],
    rng: lootRng,
    inventory,
    phase: () => clock.state.phase,
    lightAt: (p) => light.levelAt(p),
    litThreshold: lightConfig.litThreshold,
    ringAt: (x, z) => terrain?.ringAt(x, z) ?? 1,
    groundAt: (x, z) => physics.groundHeightAt(x, z) ?? 0,
    owner: (eid) => c.Player.playerId[eid],
    channelTarget: (eid) => interactions.channelOf(eid)?.target,
    pickupReach: config.interaction.reach + WORLD_ITEM_RADIUS,
  });
  // Off (#37), it has no sites, so it offers and finds no container; it stays registered because
  // its update also rots drops and drops fighters' loot.
  interactions.register(loot.provider);
  // The camp fire (#52), at the crafting station's campfire: the camp's centre. Tier 1 until camp
  // tiers exist (#53).
  const campfireOn =
    options.campfireOn ??
    sessionPresetFor(presets, options.mode, options.sessionLength ?? 'STANDARD').campfire ??
    false;
  const campfireDef = content.all(CampfireType)[0];
  if (campfireOn && campfireDef) {
    const at = { ...DEFAULT_CRAFTING.campfire, ...options.config?.crafting?.campfire };
    campfire = createCampfire({
      world,
      c,
      events,
      content,
      def: campfireDef,
      tier: 1,
      at: { x: at.x, y: physics.groundHeightAt(at.x, at.z) ?? 0, z: at.z },
      light,
      inventory,
      tick: () => tick,
      dt: DT,
    });
  }
  const craftingOn =
    options.craftingOn ??
    sessionPresetFor(presets, options.mode, options.sessionLength ?? 'STANDARD').crafting ??
    false;
  const craftingConfig: CraftingConfig = { ...DEFAULT_CRAFTING, ...options.config?.crafting };
  const crafting = createCrafting({
    c,
    events,
    tick: () => tick,
    content,
    config: craftingConfig,
    on: craftingOn,
    inventory,
    stash,
    begin: (eid, target) => interactions.begin(eid, target),
    channelTarget: (eid) => interactions.channelOf(eid)?.target,
    inReach: (eid, at) => interactions.inReach(eid, at),
    equipped: (eid) =>
      Object.values(equipment.get(eid) ?? {}).flatMap((s) => (s ? [s.itemId] : [])),
  });
  interactions.register(crafting.provider);
  /** In-game intent handlers from every feature. A new feature adds one spread here. */
  const intentHandlers: IntentHandlers = {
    ...inventory.intents,
    ...stash.intents,
    ...equipment.intents,
    ...interactions.intents,
    ...light.intents,
    ...crafting.intents,
    ...(campfire ? campfire.intents : {}),
  };
  for (const { itemId, count } of options.start?.stash ?? []) {
    if (stash.put(itemId, count) > 0)
      throw new Error(`start: ${itemId} x${count} does not fit the stash`);
  }

  /**
   * Bring a joining player up to their described start (#306) through the normal rules: XP is
   * awarded (levels and perks follow), gear is given and put on with the EQUIP intent, the pack
   * is given, and the flashlight's charge set through its resource pool.
   */
  const applyPlayerStart = (eid: number, s: PlayerStartState): void => {
    if (s.xp) progression.awardStart(eid, s.xp);
    for (const itemId of s.equipped ?? []) {
      const kind = content.get(ItemType, itemId)?.equipSlot;
      const worn = equipment.get(eid);
      const slot = PLAYER_EQUIPMENT_SLOTS.find((q) => PLAYER_SLOT_KINDS[q] === kind && !worn?.[q]);
      if (!slot) throw new Error(`start: no free slot for ${itemId}`);
      if (inventory.give(eid, itemId, 1) > 0) throw new Error(`start: no room to equip ${itemId}`);
      const stack = [...(inventory.get(eid)?.slots ?? [])]
        .reverse()
        .find((st) => st?.itemId === itemId);
      const outcome = intentHandlers.EQUIP?.(eid, {
        type: 'EQUIP',
        itemInstanceId: stack?.instanceId ?? -1,
        slot,
      });
      if (!outcome?.ok) throw new Error(`start: could not equip ${itemId} (${outcome?.reason})`);
    }
    const playerId = Player.playerId[eid];
    if (s.crew && playerId !== undefined && party.size(playerId) === 0) {
      for (const [i, id] of s.crew.entries()) {
        const type = content.get(ChihuahuaType, id);
        if (!type) throw new Error(`start: no chihuahua "${id}"`);
        // A name it already answers to is held to a party's rules, as one the player gives.
        const asked = s.crewNames?.[i];
        const named =
          asked === undefined
            ? undefined
            : checkName(
                asked,
                nameFilter,
                party.get(playerId).members.map((m) => m.name),
              );
        if (named && !named.ok) throw new Error(`start: "${asked}" is refused (${named.reason})`);
        const given = named?.ok ? named.name : undefined;
        const joined = party.add(playerId, {
          chihuahuaId: id,
          name: given ?? resolveText(type.name),
          day: clock.state.day,
          ...(given !== undefined ? { named: true } : {}),
        });
        if (!joined) throw new Error(`start: no room in the party for ${id}`);
      }
    }
    for (const { itemId, count } of s.inventory ?? []) {
      if (inventory.give(eid, itemId, count) > 0) {
        throw new Error(`start: ${itemId} x${count} does not fit the pack`);
      }
    }
    if (s.lightCharge !== undefined && light.chargePool.has(eid)) {
      const fraction = Math.min(1, Math.max(0, s.lightCharge));
      const charge = fraction * light.chargePool.max(eid);
      if (charge !== light.chargePool.current(eid)) light.chargePool.set(eid, charge);
    }
  };

  let accumulator = 0;
  const profiler = options.profiler;
  const systemNames = systems.map((s) => s.name);

  function tickOnce(): void {
    tick += 1;
    const ctx: SimContext = {
      world,
      c,
      mode: options.mode,
      tick,
      dt: DT,
      events,
      config,
      physics,
      inputQueues,
      weapons,
      clock,
      interactions,
      progression,
      ...(downed ? { downed } : {}),
      ...(campfire ? { campfire } : {}),
      ...(mark ? { mark } : {}),
      ai,
      observation,
      ...(options.othersAround ? { othersAround: options.othersAround } : {}),
      deepWaterAt,
    };
    if (!profiler || profiler.enabled === false) {
      for (const run of runners) run(ctx);
      crafting.endTick();
      return;
    }
    // Same runners in the same order, with a clock read around each one.
    const start = profiler.now();
    let before = start;
    for (let i = 0; i < runners.length; i++) {
      (runners[i] as (ctx: SimContext) => void)(ctx);
      const after = profiler.now();
      profiler.system(systemNames[i] as string, after - before);
      before = after;
    }
    profiler.tick(before - start);
    crafting.endTick(); // outside the timed systems: it looks only at players whose pack changed
  }

  function snapshotEntity(eid: number): EntityState {
    const state: EntityState = { kind: Kind.value[eid] ?? 'PROP' };
    if (Transform.x[eid] !== undefined) {
      state.transform = {
        x: Transform.x[eid] as number,
        y: Transform.y[eid] as number,
        z: Transform.z[eid] as number,
        yaw: Transform.yaw[eid] as number,
      };
    }
    if (Velocity.x[eid] !== undefined) {
      state.velocity = {
        x: Velocity.x[eid] as number,
        y: Velocity.y[eid] as number,
        z: Velocity.z[eid] as number,
      };
    }
    if (Player.playerId[eid] !== undefined) {
      const grounded = CharacterBody.grounded[eid] ?? false;
      state.player = {
        playerId: Player.playerId[eid] as string,
        displayName: Player.displayName[eid] as string,
        connected: Player.connected[eid] as boolean,
        appearance: Player.appearance[eid] as Appearance,
        pitch: Look.pitch[eid] ?? 0,
        grounded,
        movement: grounded ? (Mover.mode[eid] ?? 'IDLE') : 'AIRBORNE',
        stamina: Stamina.current[eid] ?? 0,
      };
      const visible = equipment.visible(eid);
      if (visible) state.player.equipment = visible;
      const carried = light.state(eid);
      if (carried) state.player.light = carried;
      const down = downed?.stateOf(eid);
      if (down) state.player.downed = down;
    }
    const fight = Combat.state[eid];
    if (fight && Health.current[eid] !== undefined) {
      state.combat = {
        health: Health.current[eid] as number,
        healthMax: Health.max[eid] as number,
        action: fight.action,
        phase: combatPhase(fight),
      };
      const radius = Hitbox.radius[eid] as number;
      const height = Hitbox.height[eid] as number;
      if (radius !== PLAYER_HITBOX.radius || height !== PLAYER_HITBOX.height)
        state.combat.body = { radius, height };
    }
    if (hasComponent(world, eid, WorldItem)) {
      state.item = {
        itemId: WorldItem.itemId[eid] as string,
        count: WorldItem.count[eid] as number,
      };
      const rotsAt = WorldItem.despawnTick[eid];
      if (rotsAt !== undefined) state.item.rotsAtTick = rotsAt;
    }
    return state;
  }

  /** Fighter components' starting values (the components themselves are already added). */
  function initFighter(
    eid: number,
    faction: string,
    healthMax: number,
    box: { radius: number; height: number } = PLAYER_HITBOX,
  ): void {
    Health.max[eid] = healthMax;
    Health.current[eid] = healthMax;
    DamageResistance.armor[eid] = 0;
    DamageResistance.resist[eid] = { PHYSICAL: 0, FIRE: 0, LIGHT: 0 };
    DamageResistance.area[eid] = undefined;
    Combat.state[eid] = idleCombat();
    Combat.faction[eid] = faction;
    Combat.struck[eid] = [];
    Combat.push[eid] = null;
    Combat.moves[eid] = neutralModifiers(config.movement.staminaMax);
    Hitbox.radius[eid] = box.radius;
    Hitbox.height[eid] = box.height;
    Stamina.sinceDrain[eid] = 0;
    Stamina.exhausted[eid] = false;
  }

  const sim: Sim = {
    seed: options.seed,
    lootSeed,
    containersOn,
    downedRulesOn,
    craftingOn,
    mode: options.mode,
    events,
    physics,
    config,
    terrain,
    zoneAt: (position) => terrain?.zoneAt(position.x, position.z) ?? null,
    systemNames,
    get tick() {
      return tick;
    },
    get timeMs() {
      return tick * TICK_MS;
    },
    get alpha() {
      return accumulator / DT;
    },
    get phase() {
      return clock.state.phase;
    },
    get phaseClock() {
      return clock.state;
    },

    setSessionLength(sessionLength) {
      if (tick > 0) throw new Error('setSessionLength: the game is already running');
      preset = sessionPresetFor(presets, options.mode, sessionLength);
      clock.reset(preset, tick * TICK_MS, startPhase, startDay);
    },

    setStartPhase(phase) {
      if (tick > 0) throw new Error('setStartPhase: the game is already running');
      if (!PHASES.includes(phase)) throw new RangeError(`setStartPhase: unknown phase ${phase}`);
      startPhase = phase;
      clock.reset(clock.currentPace, tick * TICK_MS, phase, startDay);
    },

    phaseSync: () => clock.sync(tick),

    step(dtSeconds) {
      if (!(dtSeconds >= 0)) throw new RangeError(`step() needs dt >= 0, got ${dtSeconds}`);
      accumulator += dtSeconds;
      let ran = 0;
      while (accumulator >= DT && ran < MAX_TICKS_PER_STEP) {
        tickOnce();
        accumulator -= DT;
        ran++;
      }
      // After a long stall, drop the backlog rather than fast-forwarding.
      if (accumulator >= DT) accumulator = accumulator % DT;
      return ran;
    },

    tickOnce,

    applyInput(playerId, cmd) {
      const eid = players.get(playerId);
      if (eid === undefined || !Player.connected[eid]) return;
      const queue = inputQueues.get(eid) ?? [];
      if (cmd.seq <= (PlayerInput.lastSeq[eid] ?? 0) || queue.some((c) => c.seq === cmd.seq)) {
        return;
      }
      queue.push(cmd);
      queue.sort((a, b) => a.seq - b.seq);
      if (queue.length > MAX_QUEUED_INPUTS) queue.splice(0, queue.length - MAX_QUEUED_INPUTS);
      inputQueues.set(eid, queue);
    },

    addPlayer(playerId, { displayName, appearance }) {
      if (players.has(playerId)) throw new Error(`Player "${playerId}" is already in the sim`);
      if (players.size >= MAX_PLAYERS) throw new Error('Sim is full');
      const eid = addEntity(world);
      for (const comp of PLAYER_COMPONENTS) addComponent(world, eid, comp);
      Kind.value[eid] = 'PLAYER';
      // Spawn around the camp centre in join order, so players do not overlap, unless the start
      // puts this player out in the forest (#306).
      const slot = players.size;
      const start = options.start?.players?.[playerId];
      const spot =
        start?.place && options.world && terrain
          ? startSpot(options.world, terrain, physics, start.place, slot)
          : null;
      const at = spot ? null : campSpot(slot);
      const sx = spot ? spot.x : at!.x;
      const sz = spot ? spot.z : at!.z;
      const syaw = spot?.yaw ?? 0;
      const sy = at ? at.y : (physics.groundHeightAt(sx, sz) ?? 0) + 0.05;
      setVec3(Transform, eid, sx, sy, sz);
      physics.addCharacter(eid, { x: sx, y: sy, z: sz });
      CharacterBody.grounded[eid] = false;
      Look.yaw[eid] = syaw;
      Look.pitch[eid] = 0;
      Mover.viewHeld[eid] = undefined;
      Mover.mode[eid] = 'IDLE';
      Mover.prevButtons[eid] = 0;
      Mover.low[eid] = 0;
      Mover.cramped[eid] = false;
      Stamina.max[eid] = config.movement.staminaMax;
      Stamina.current[eid] = config.movement.staminaMax;
      Stamina.sinceDrain[eid] = 0;
      Stamina.exhausted[eid] = false;
      Inventory.state[eid] = createInventory(config.inventory.playerSlots);
      progression.init(eid);
      equipment.init(eid);
      startOut(eid);
      initFighter(eid, PLAYER_FACTION, config.combat.playerHealthMax);
      Transform.yaw[eid] = syaw;
      setVec3(Velocity, eid, 0, 0, 0);
      Player.playerId[eid] = playerId;
      Player.displayName[eid] = displayName;
      Player.connected[eid] = true;
      Player.appearance[eid] = sanitizeAppearance(appearance);
      PlayerInput.current[eid] = undefined;
      PlayerInput.lastSeq[eid] = 0;
      players.set(playerId, eid);
      // Stats from sources keyed by the player (a crew kept from before a rejoin, #458) now that
      // the entity is theirs: `init` above ran before it had their id.
      equipment.refreshStats(eid);
      events.emit({ type: 'PLAYER_JOINED', tick, playerId, entityId: eid });
      if (start) applyPlayerStart(eid, start);
      return eid;
    },

    removePlayer(playerId) {
      const eid = players.get(playerId);
      if (eid === undefined) return;
      players.delete(playerId);
      inputQueues.delete(eid);
      downed?.forget(eid);
      mark?.remove(eid);
      interactions.forget(eid);
      physics.removeCharacter(eid);
      for (const store of PLAYER_COMPONENTS) {
        for (const field of Object.values(store) as unknown[][]) field[eid] = undefined;
      }
      removeEntity(world, eid);
      events.emit({ type: 'PLAYER_LEFT', tick, playerId, entityId: eid });
    },

    setPlayerAppearance(playerId, appearance) {
      const eid = players.get(playerId);
      if (eid === undefined) return;
      Player.appearance[eid] = sanitizeAppearance(appearance, Player.appearance[eid] as Appearance);
    },

    setPlayerConnected(playerId, connected) {
      const eid = players.get(playerId);
      if (eid === undefined || Player.connected[eid] === connected) return;
      Player.connected[eid] = connected;
      // Either way, nothing queued from the old connection applies any more.
      inputQueues.delete(eid);
      PlayerInput.current[eid] = undefined;
      // A client that joins again knows nothing of where it looked before.
      Mover.viewHeld[eid] = undefined;
      if (connected) PlayerInput.lastSeq[eid] = 0;
      const type = connected ? 'PLAYER_RECONNECTED' : 'PLAYER_DISCONNECTED';
      events.emit({ type, tick, playerId, entityId: eid });
    },

    isPlayerConnected(playerId) {
      const eid = players.get(playerId);
      return eid !== undefined && Player.connected[eid] === true;
    },

    hasPlayer: (playerId) => players.has(playerId),
    playerEntity: (playerId) => players.get(playerId),
    lastProcessedInput(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? 0 : (PlayerInput.lastSeq[eid] ?? 0);
    },

    getPlayerMotion(playerId) {
      const eid = players.get(playerId);
      if (eid === undefined) return undefined;
      return {
        x: Transform.x[eid] as number,
        y: Transform.y[eid] as number,
        z: Transform.z[eid] as number,
        yaw: Transform.yaw[eid] as number,
        viewHeld: Mover.viewHeld[eid],
        pitch: Look.pitch[eid] as number,
        vx: Velocity.x[eid] as number,
        vy: Velocity.y[eid] as number,
        vz: Velocity.z[eid] as number,
        grounded: CharacterBody.grounded[eid] as boolean,
        mode: Mover.mode[eid] as MovementMode,
        stamina: Stamina.current[eid] as number,
        sinceDrain: Stamina.sinceDrain[eid] as number,
        exhausted: Stamina.exhausted[eid] as boolean,
        prevButtons: Mover.prevButtons[eid] as number,
        low: Mover.low[eid],
        cramped: Mover.cramped[eid] ?? false,
        lastSeq: PlayerInput.lastSeq[eid] as number,
        current: PlayerInput.current[eid],
        combat: copyCombat(Combat.state[eid] as CombatMotion),
      };
    },

    previewAttack(playerId, buttons, afterDodge = false) {
      const eid = players.get(playerId);
      const state = eid === undefined ? undefined : Combat.state[eid];
      if (eid === undefined || !state) return null;
      const combat = copyCombat(state);
      if (afterDodge && combat.action === 'DODGE') combat.elapsed = combat.duration;
      const stats = fighterStats({ c }, eid);
      const weapon = weapons.forItem(Equipment.state[eid]?.MAIN_HAND?.itemId);
      const yaw = Transform.yaw[eid] as number;
      const { started } = stepCombat(
        combat,
        {
          buttons,
          moveX: 0,
          moveY: 0,
          yaw,
          grounded: CharacterBody.grounded[eid] ?? true,
          cramped: Mover.cramped[eid] ?? false,
        },
        {
          current: Stamina.current[eid] as number,
          exhausted: Stamina.exhausted[eid] as boolean,
          sinceDrain: Stamina.sinceDrain[eid] as number,
        },
        (kind, step) => resolveAttack(kind, weapon, stats, step),
        config.combat,
      );
      return started === null ? null : combat.attack;
    },

    setPlayerMotion(playerId, m) {
      const eid = players.get(playerId);
      if (eid === undefined) return;
      setVec3(Transform, eid, m.x, m.y, m.z);
      Transform.yaw[eid] = m.yaw;
      Mover.viewHeld[eid] = m.viewHeld;
      Look.yaw[eid] = m.yaw;
      Look.pitch[eid] = m.pitch;
      setVec3(Velocity, eid, m.vx, m.vy, m.vz);
      CharacterBody.grounded[eid] = m.grounded;
      Mover.mode[eid] = m.mode;
      Stamina.current[eid] = m.stamina;
      Stamina.sinceDrain[eid] = m.sinceDrain;
      Stamina.exhausted[eid] = m.exhausted;
      Mover.prevButtons[eid] = m.prevButtons;
      Mover.low[eid] = m.low;
      Mover.cramped[eid] = false;
      const height = crouchedHeight(PLAYER_HITBOX.height, m.low ?? 0, config.movement);
      Hitbox.height[eid] = height;
      physics.setCharacterHeight(eid, height);
      PlayerInput.lastSeq[eid] = m.lastSeq;
      PlayerInput.current[eid] = m.current;
      Combat.state[eid] = copyCombat(m.combat);
      Combat.struck[eid] = [];
      Combat.push[eid] = null;
      inputQueues.delete(eid);
      physics.setCharacterPosition(eid, { x: m.x, y: m.y, z: m.z });
    },

    handleIntent(playerId, intent) {
      // Own keys only: an untrusted type such as "__proto__" or "toString" must not resolve.
      const type: unknown = intent.type;
      if (typeof type !== 'string' || !Object.hasOwn(intentHandlers, type)) return null;
      const handler = intentHandlers[type as Intent['type']] as
        ((eid: number, intent: Intent) => IntentOutcome) | undefined;
      if (typeof handler !== 'function') return null;
      const eid = players.get(playerId);
      if (eid === undefined || !Player.connected[eid]) return { ok: false, reason: 'NOT_IN_GAME' };
      return handler(eid, intent);
    },

    giveItem(playerId, itemId, count) {
      const eid = players.get(playerId);
      if (eid === undefined) throw new Error(`Player "${playerId}" is not in the sim`);
      return inventory.give(eid, itemId, count);
    },

    getInventory(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? undefined : inventory.get(eid);
    },

    inventorySync(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? undefined : inventory.sync(eid);
    },

    stash: {
      id: stash.id,
      position: stash.position,
      get: () => stash.get(),
      count: (itemId) => stash.count(itemId),
      take: (itemId, count) => stash.take(itemId, count),
      put: (itemId, count) => stash.put(itemId, count),
    },
    stashSync: () => stash.sync(),
    campfire,
    campfireSync: () => campfire?.sync(),
    get mark() {
      return mark;
    },
    get waves() {
      return waves;
    },
    skipToPhase(phase) {
      for (const event of clock.skipTo(phase, tick * TICK_MS, tick)) events.emit(event);
    },
    markSync(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? undefined : mark?.sync(eid);
    },
    packSync: () => downed?.sync(tick) ?? [],
    getPacks: () => downed?.packs() ?? [],

    getEquipment(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? undefined : equipment.get(eid);
    },

    getStats(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? undefined : equipment.stats(eid);
    },

    equipmentSync(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? undefined : equipment.sync(eid);
    },

    mirrorSpentNodes: (spent) => nodeBodies.sync(spent),

    mirrorEquipment(playerId, state, stats) {
      const eid = players.get(playerId);
      if (eid === undefined) return;
      equipment.mirror(eid, state, stats);
    },

    mirrorLight(playerId, on) {
      const eid = players.get(playerId);
      if (eid !== undefined && c.LightSource.on[eid] !== undefined) c.LightSource.on[eid] = on;
    },

    spawnCombatant(o) {
      const eid = addEntity(world);
      for (const comp of [Kind, Transform, Velocity, CombatProfile, CombatControl]) {
        addComponent(world, eid, comp);
      }
      for (const comp of FIGHTER_COMPONENTS) addComponent(world, eid, comp);
      Kind.value[eid] = o.kind ?? 'ENEMY';
      setVec3(Transform, eid, o.position.x, o.position.y, o.position.z);
      Transform.yaw[eid] = o.yaw ?? 0;
      setVec3(Velocity, eid, 0, 0, 0);
      const rules = config.equipment.statRules;
      const stats = {} as CharacterStats;
      for (const [stat, rule] of Object.entries(rules) as [
        keyof CharacterStats,
        { base: number },
      ][]) {
        stats[stat] = o.stats?.[stat] ?? rule.base;
      }
      stats.STAMINA_MAX = o.staminaMax ?? config.movement.staminaMax;
      CombatProfile.stats[eid] = stats;
      CombatProfile.moveset[eid] = o.moveset ?? config.combat.unarmedMoveset;
      CombatProfile.attackSpeed[eid] = stats.ATTACK_SPEED;
      CombatProfile.weight[eid] = o.weight ?? 1;
      CombatProfile.passable[eid] = o.passable ?? false;
      CombatProfile.xpTier[eid] = o.xpTier;
      CombatProfile.lootTable[eid] = o.lootTable;
      CombatControl.buttons[eid] = 0;
      CombatControl.moveX[eid] = 0;
      CombatControl.moveY[eid] = 0;
      CombatControl.yaw[eid] = o.yaw ?? 0;
      initFighter(eid, o.faction, o.healthMax, o.hitbox);
      DamageResistance.armor[eid] = Math.max(0, o.armor ?? 0);
      DamageResistance.area[eid] = o.areaWeakness
        ? {
            minArc: (o.areaWeakness.minArcDegrees * Math.PI) / 180,
            multiplier: o.areaWeakness.multiplier,
          }
        : undefined;
      for (const type of DAMAGE_TYPES) {
        (DamageResistance.resist[eid] as Record<DamageType, number>)[type] = o.resist?.[type] ?? 0;
      }
      Stamina.max[eid] = stats.STAMINA_MAX;
      Stamina.current[eid] = stats.STAMINA_MAX;
      return eid;
    },

    despawnCombatant(eid) {
      if (!hasComponent(world, eid, CombatProfile)) return; // players leave by removePlayer
      ai.forget(eid);
      statuses.clear(eid);
      if (physics.hasCharacter(eid)) physics.removeCharacter(eid);
      for (const field of Object.values(CharacterBody) as unknown[][]) field[eid] = undefined;
      for (const store of [
        Kind,
        Transform,
        Velocity,
        CombatProfile,
        CombatControl,
        ...FIGHTER_COMPONENTS,
      ]) {
        for (const field of Object.values(store) as unknown[][]) field[eid] = undefined;
      }
      removeEntity(world, eid);
    },

    setCombatantControl(eid, control) {
      if (!hasComponent(world, eid, CombatControl)) return;
      CombatControl.buttons[eid] = control.buttons;
      CombatControl.moveX[eid] = control.moveX ?? 0;
      CombatControl.moveY[eid] = control.moveY ?? 0;
      if (control.yaw !== undefined) {
        CombatControl.yaw[eid] = control.yaw;
        Transform.yaw[eid] = control.yaw;
      }
    },

    getCombatant(eid) {
      const fight = Combat.state[eid];
      if (!fight || Health.current[eid] === undefined) return undefined;
      return {
        health: Health.current[eid] as number,
        healthMax: Health.max[eid] as number,
        stamina: Stamina.current[eid] as number,
        staminaMax: Stamina.max[eid] as number,
        action: fight.action,
        phase: combatPhase(fight),
        faction: Combat.faction[eid] as string,
      };
    },

    getProgression(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? undefined : progression.get(eid);
    },

    progressionSync(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? undefined : progression.sync(eid);
    },

    discoverPoi(playerId, poiKey) {
      const eid = players.get(playerId);
      return eid === undefined ? 0 : progression.discoverPoi(eid, poiKey);
    },

    awardRecruitment(playerId, rarity) {
      const eid = players.get(playerId);
      return eid === undefined ? 0 : progression.awardRecruitment(eid, rarity);
    },

    awardCampUpgrade(tier) {
      return progression.awardCampUpgrade([...players.values()], tier);
    },

    getLight: (eid) => light.get(eid),

    attachLight(eid, sourceId) {
      if (!hasComponent(world, eid, Kind)) throw new Error(`No entity ${eid}`);
      light.attach(eid, sourceId);
    },

    lightLevelAt: (position) => light.levelAt(position),
    isInLight: (eid) => light.isInLight(eid),

    lightSync(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? undefined : light.sync(eid);
    },
    knownRecipes(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? [] : crafting.known(eid);
    },
    craftingStation: { ...craftingConfig.campfire },
    recipesSync(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? undefined : crafting.sync(eid);
    },

    snapshot() {
      const entities: Record<EntityId, EntityState> = {};
      const eids = [...query(world, [Kind])].sort((a, b) => a - b);
      for (const eid of eids) entities[eid] = snapshotEntity(eid);
      return { tick, timeMs: tick * TICK_MS, phase: clock.state.phase, entities };
    },

    resourceNodeSync: () => resourceNodes.sync(),
    getResourceNode: (nodeId) => resourceNodes.view(nodeId),
    containerSync: () => loot.sync(),
    getContainer: (id) => loot.view(id),
    lootContextAt: (p) => loot.contextAt(p),
    rollLoot: (tableId, context, seedLabel) =>
      loot.roller.roll(tableId, context, lootRng.fork(`roll:${seedLabel}`)),
    dropLoot: (tableId, p) => loot.drop(tableId, p),
    getInteraction(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? undefined : interactions.channelOf(eid);
    },

    // Enemies the zone spawner made (#44): it despawns only its own.
    spawnEnemy(enemyId, at, yaw = 0) {
      const def = content.get(EnemyType, enemyId);
      if (!def) throw new Error(`spawnEnemy: no enemy "${enemyId}"`);
      kindsMet.set(enemyId, (kindsMet.get(enemyId) ?? 0) + 1);
      return spawnBody(def, at, yaw, 'ENEMY');
    },

    spawnWildChihuahua(chihuahuaId, at, yaw = 0) {
      const type = content.get(ChihuahuaType, chihuahuaId);
      if (!type) throw new Error(`spawnWildChihuahua: no chihuahua "${chihuahuaId}"`);
      const eid = spawnWild(type, at, yaw);
      encounters.adopt(eid, type.id, tick);
      return eid;
    },

    wildChihuahua: (eid) => encounters.typeOf(eid),
    crewBodies: () => crewMembers?.bodies() ?? [],
    crewSync: () =>
      crewMembers?.sync(tick) ?? { type: 'CREW_MEMBERS', tick, full: true, members: [] },
    getParty: (playerId) => party.get(playerId),
    setPartyMemberTaken: (playerId, instanceId, taken) =>
      party.setTaken(playerId, instanceId, taken),
    partySync: (playerId) => party.sync(playerId, tick),
    wildChihuahuaSync: () => encounters.sync(tick),
    enemySync: () => ({
      type: 'ENEMIES',
      tick,
      full: true,
      enemies: ai.enemyIds(),
    }),
    recruitmentTrial: (playerId) => recruitment.trialOf(playerId),

    warnCreature(eid, by) {
      encounters.warn(eid, by, tick);
    },

    emitNoise(at, radius, source) {
      ai.emitNoise(at.x, at.y, at.z, radius, source ?? null);
    },

    getAi: (eid) => ai.view(eid),
    observe: (eid, o) => observation.watch(eid, o),
    observedBy: (eid) =>
      [...observation.observedBy(eid)]
        .map((p) => c.Player.playerId[p])
        .filter((id): id is string => id !== undefined)
        .sort(),
    observationCost: () => ({ ...observation.counters }),
    applyStatus: (eid, status, seconds) => statuses.apply(eid, status, seconds),
    hasStatus: (eid, status) => statuses.has(eid, status),

    aiCost: () => ({
      ...ai.counters,
      enemies: ai.enemies().length,
      navChunks: ai.grid.builtChunks,
    }),

    *prebuildNav() {
      const encounters = options.chihuahuaEncounters ?? preset.chihuahuaEncounters.enabled;
      if (!spawnsOn() && !nightWavesOn && !encounters) return 0;
      const fire = { ...DEFAULT_CRAFTING.campfire, ...options.config?.crafting?.campfire };
      const reach = content.all(MarkRulesType)[0]?.waves.maxFromCamp ?? 0;
      const margin = aiOptions?.navPrebuildMargin ?? DEFAULT_AI.navPrebuildMargin;
      return yield* ai.grid.buildAround(fire.x, fire.z, reach + margin);
    },

    dispose() {
      physics.dispose();
    },
  };
  /** An enemy body from a definition, with its AI (#44; `spawnEnemy`, wild chihuahuas). */
  function spawnBody(
    def: EnemyDef,
    at: { x: number; y?: number; z: number },
    yaw: number,
    kind: EntityKind,
  ) {
    const y = at.y ?? physics.groundHeightAt(at.x, at.z) ?? 0;
    const feet = { x: at.x, y, z: at.z };
    const { radius, height } = def.body;
    const eid = sim.spawnCombatant({
      faction: def.faction,
      kind,
      position: feet,
      yaw,
      healthMax: def.healthMax,
      staminaMax: def.staminaMax,
      stats: def.stats as Partial<CharacterStats>,
      moveset: def.moveset,
      armor: def.armor,
      resist: def.resist,
      areaWeakness: def.areaWeakness,
      hitbox: { radius, height },
      weight: def.body.weight,
      passable: def.flight !== undefined || passableKind(kind),
      xpTier: def.xpTier,
    });
    // A body the character controller moves: every static collider stops it. A flier (#47) has
    // none: the AI flies it straight, over everything.
    if (!def.flight) {
      addComponent(world, eid, CharacterBody);
      CharacterBody.grounded[eid] = false;
      physics.addCharacter(eid, feet, {
        radius,
        halfHeight: Math.max(0.05, height / 2 - radius),
      });
    }
    ai.adopt(eid, def, { x: at.x, z: at.z });
    events.emit({
      type: 'ENEMIES',
      tick,
      full: false,
      enemies: [{ entity: eid, enemyId: def.id }],
    });
    return eid;
  }

  const spawnedByZone = new Set<number>();
  const inFireLight = (x: number, z: number): boolean =>
    options.enemySpawnTuning?.dayHoldSeconds !== undefined &&
    fireBars(campfire?.zone() ?? null, true, x, z, 0.5);
  // Sends a zone enemy off, out by a spot it can stand on, heeding nobody unless struck (#393).
  const gone = new Set<number>();
  const sendOff = (eid: number): void => {
    gone.add(eid);
    const camp = { ...DEFAULT_CRAFTING.campfire, ...options.config?.crafting?.campfire };
    const ex = Transform.x[eid] as number;
    const ez = Transform.z[eid] as number;
    const wade = content.get(EnemyType, ai.view(eid)?.enemyId ?? '')?.ai.maxWadeDepth ?? 0;
    const far = Math.hypot(ex - camp.x, ez - camp.z) + 60;
    const to = wayOut(camp, { x: ex, z: ez }, far, (x, z) => ai.grid.walkableAt(x, z, wade));
    ai.sendAway(eid, to.x, to.z);
  };
  // The first days' pace (#393): day spawns counted by day, and when the next may set out (s).
  const pace = options.enemySpawnTuning?.dayPace;
  const paced = { day: -1, count: 0, nextAt: 0 };
  const seconds = (): number => (tick * TICK_MS) / 1000;
  const paceAllows = (): boolean => {
    if (!pace || clock.state.phase === 'NIGHT') return true;
    if (paced.day !== clock.state.day) return seconds() >= paced.nextAt;
    return paced.count < pace.perDay && seconds() >= paced.nextAt;
  };
  // A new game's quiet start (#46): by the clock, or until a player is armed (#393, `armedGrace`).
  const armedGrace = options.enemySpawnTuning?.armedGrace;
  let armedAt: number | null = null;
  if (armedGrace) {
    ai.useSpawner(() => {
      if (armedAt !== null) return;
      for (const p of players.values()) {
        if (Player.connected[p] === true && Equipment.state[p]?.MAIN_HAND) {
          armedAt = seconds();
          return;
        }
      }
    });
  }
  const graceOver = (): boolean => {
    if (startDay > 1) return true;
    if (!armedGrace) {
      return (
        seconds() >= (options.enemySpawnTuning?.graceSeconds ?? preset.enemySpawns.graceSeconds)
      );
    }
    const due =
      armedAt === null
        ? armedGrace.latestSeconds
        : Math.min(armedGrace.latestSeconds, armedAt + armedGrace.afterSeconds);
    return seconds() >= Math.max(armedGrace.earliestSeconds, due);
  };
  const zones = new Map<string, ZoneDef>(content.all(ZoneType).map((z) => [z.id, z]));
  ai.useSpawner(
    createSpawner({
      rng: rootRng.fork('ai-spawner'),
      config: { ...DEFAULT_AI.population, ...options.config?.ai?.population },
      phase: () => clock.state.phase,
      players: () => {
        const out: { x: number; z: number }[] = [];
        for (const eid of players.values()) {
          if (Player.connected[eid] !== true || !isTargetable(c, eid)) continue;
          out.push({ x: Transform.x[eid] as number, z: Transform.z[eid] as number });
        }
        return out;
      },
      present: () =>
        [...players.values()]
          .filter((eid) => Player.connected[eid] === true)
          .map((eid) => ({ x: Transform.x[eid] as number, z: Transform.z[eid] as number })),
      spawned: () =>
        [...spawnedByZone]
          .filter((eid) => ai.has(eid))
          .map((eid) => ({
            eid,
            x: Transform.x[eid] as number,
            z: Transform.z[eid] as number,
            up: Combat.state[eid]?.action !== 'DEFEATED',
          })),
      zoneAt: (x, z) => (terrain ? terrain.zoneAt(x, z).id : null),
      tablesFor: (zoneId) =>
        (zones.get(zoneId)?.enemyTables ?? [])
          .map((id) => content.get(EnemyTableType, id))
          .filter((t) => t !== undefined),
      // A kind a first-of-its-kind scare still waits to show is held back (#491, #505).
      enemy: (enemyId) => (scaresNow?.holds(enemyId) ? undefined : content.get(EnemyType, enemyId)),
      walkable: (x, z, maxDepth) => ai.grid.walkableAt(x, z, maxDepth),
      watched: (x, z) => ai.watched({ x, y: (physics.groundHeightAt(x, z) ?? 0) + 1, z }),
      insideFire: (x, z, bodyRadius) => fireBars(campfire?.zone() ?? null, true, x, z, bodyRadius),
      sourceLight: (x, z) =>
        light.sourceLevelAt({ x, y: (physics.groundHeightAt(x, z) ?? 0) + 1, z }),
      spawn: (enemyId, x, z, yaw) => {
        const eid = sim.spawnEnemy(enemyId, { x, z }, yaw);
        spawnedByZone.add(eid);
        if (pace && clock.state.phase !== 'NIGHT') {
          if (paced.day !== clock.state.day) paced.count = 0;
          paced.day = clock.state.day;
          paced.count++;
        }
        // A visitor (#393): outside NIGHT a new spawn makes for where the nearest player stands,
        // so one who lingers by camp is found; a burning fire still holds it at its edge (#52).
        if (options.enemySpawnTuning?.visitPlayer && clock.state.phase !== 'NIGHT') {
          let best: { x: number; z: number } | null = null;
          let bestD = Infinity;
          for (const p of players.values()) {
            if (Player.connected[p] !== true) continue;
            const px = Transform.x[p] as number;
            const pz = Transform.z[p] as number;
            const d = Math.hypot(px - x, pz - z);
            if (d < bestD) {
              bestD = d;
              best = { x: px, z: pz };
            }
          }
          if (best && !inFireLight(best.x, best.z)) ai.summon(eid, best.x, best.z);
        }
        return eid;
      },
      despawn: (eid) => {
        spawnedByZone.delete(eid);
        sim.despawnCombatant(eid);
      },
      // The preset's switch (or the game's override), and a quiet start to a new game (#46): a
      // game started later on (a test start, a save) is already under way.
      enabled: () =>
        (options.enemySpawns ?? preset.enemySpawns.enabled) && paceAllows() && graceOver(),
      // Outside NIGHT, the camp's surroundings stay clear (#46).
      blockedAt: (x, z) =>
        clock.state.phase !== 'NIGHT' &&
        (terrain ? terrain.distanceFromCamp(x, z) : Math.hypot(x, z)) <
          (options.enemySpawnTuning?.campClearRadius ?? preset.enemySpawns.campClearRadius),
    }),
  );

  const holdSeconds = options.enemySpawnTuning?.dayHoldSeconds;
  if (holdSeconds !== undefined) {
    // eid → seconds it has waited at the fire's edge (those already walking off are in `gone`).
    const held = new Map<number, number>();
    // eid → where it was last sent: a visitor follows a player who moved on (outside its sight).
    const sentTo = new Map<number, { x: number; z: number }>();
    ai.useSpawner((t) => {
      if (t % SERVER_TICK_HZ !== 0) return;
      for (const eid of held.keys()) if (!spawnedByZone.has(eid)) held.delete(eid);
      for (const eid of gone) if (!spawnedByZone.has(eid)) gone.delete(eid);
      for (const eid of sentTo.keys()) if (!spawnedByZone.has(eid)) sentTo.delete(eid);
      if (clock.state.phase === 'NIGHT') {
        held.clear();
        return;
      }
      for (const eid of spawnedByZone) {
        if (gone.has(eid)) continue;
        const ex = Transform.x[eid] as number;
        const ez = Transform.z[eid] as number;
        let best: { x: number; z: number } | null = null;
        let bestD = Infinity;
        for (const p of players.values()) {
          if (Player.connected[p] !== true) continue;
          const px = Transform.x[p] as number;
          const pz = Transform.z[p] as number;
          const d = Math.hypot(px - ex, pz - ez);
          if (d < bestD) {
            bestD = d;
            best = { x: px, z: pz };
          }
        }
        if (!best) continue;
        if (!inFireLight(best.x, best.z)) {
          held.delete(eid);
          const was = sentTo.get(eid);
          if (
            options.enemySpawnTuning?.visitPlayer &&
            bestD > 25 &&
            (!was || Math.hypot(was.x - best.x, was.z - best.z) > 10)
          ) {
            sentTo.set(eid, best);
            ai.summon(eid, best.x, best.z);
          }
          continue;
        }
        if (bestD > 30) {
          held.delete(eid);
          continue;
        }
        const waited = (held.get(eid) ?? 0) + 1;
        held.set(eid, waited);
        if (waited < holdSeconds) continue;
        held.delete(eid);
        // Out by a spot it can stand on, heeding nobody unless struck (combat lane's way out).
        sendOff(eid);
      }
    });
  }

  const fireHeal = options.enemySpawnTuning?.fireHealPerSecond;
  if (fireHeal !== undefined && fireHeal > 0) {
    ai.useSpawner((t) => {
      if (t % SERVER_TICK_HZ !== 0) return;
      for (const p of players.values()) {
        if (Player.connected[p] !== true || !isTargetable(c, p)) continue;
        const max = Health.max[p] as number;
        const now = Health.current[p] as number;
        if (!(now < max)) continue;
        const px = Transform.x[p] as number;
        const pz = Transform.z[p] as number;
        if (!fireBars(campfire?.zone() ?? null, true, px, pz, 0.5)) continue;
        Health.current[p] = Math.min(max, now + fireHeal);
      }
    });
  }

  if (pace) {
    /** When each one sent off was last seen at all (#400): he goes only once unseen a whole tick. */
    const seenAt = new Map<number, number>();
    ai.useSpawner((t) => {
      for (const eid of spawnedByZone)
        if (ai.has(eid) && ai.leaving(eid) && observation.observedBy(eid).size > 0)
          seenAt.set(eid, t);
      if (t % SERVER_TICK_HZ !== 0) return;
      for (const eid of gone) if (!spawnedByZone.has(eid)) gone.delete(eid);
      for (const eid of seenAt.keys()) if (!spawnedByZone.has(eid)) seenAt.delete(eid);
      // One sent off and still on his way (#400) is gone for good once nobody can see him, at any
      // distance and in any phase (one sent off at dusk does not linger into the night): the
      // walkable ground ends before the spawner's own despawn range, so he would otherwise keep
      // the day's one place. Struck, he is no longer leaving and stays.
      for (const eid of [...spawnedByZone]) {
        if (!ai.has(eid) || !ai.leaving(eid)) continue;
        const ex = Transform.x[eid] as number;
        const ez = Transform.z[eid] as number;
        if (ai.watched({ x: ex, y: (physics.groundHeightAt(ex, ez) ?? 0) + 1, z: ez })) continue;
        // Nor while any of him was seen this tick or the last: the last picture a player has must
        // not hold him (up on a stone or a log, an edge of him shows over what hides that point).
        if ((seenAt.get(eid) ?? -Infinity) >= t - 1) continue;
        seenAt.delete(eid);
        gone.delete(eid);
        spawnedByZone.delete(eid);
        sim.despawnCombatant(eid);
      }
      if (clock.state.phase === 'NIGHT') return;
      const now = seconds();
      let down = false;
      for (const p of players.values())
        if (Player.connected[p] === true && !isTargetable(c, p)) down = true;
      for (const eid of spawnedByZone) {
        if (!ai.has(eid) || ai.leaving(eid) || Combat.state[eid]?.action === 'DEFEATED') continue;
        // A player is down: whoever is about walks off and stays gone.
        if (down) sendOff(eid);
        // One still about: the next waits until the gap after it is beaten or leaves.
        else paced.nextAt = Math.max(paced.nextAt, now + pace.gapSeconds);
      }
      if (down) paced.nextAt = Math.max(paced.nextAt, now + pace.downedQuietSeconds);
    });
  }

  // Mark and the night's wave (#51).
  const nightWavesOn =
    options.nightWavesOn ??
    sessionPresetFor(presets, options.mode, options.sessionLength ?? 'STANDARD').nightWaves ??
    false;
  const spawnsOn = () => options.enemySpawns ?? preset.enemySpawns.enabled;
  if (nightWavesOn) {
    const camp = { ...DEFAULT_CRAFTING.campfire, ...options.config?.crafting?.campfire };
    const markRules = content.all(MarkRulesType)[0];
    if (!markRules) throw new Error('createSim: the content has no mark-rules (#51)');
    const waveRules = {
      ...markRules.waves,
      ...(options.nightWaveAtLeast === undefined ? {} : { atLeast: options.nightWaveAtLeast }),
      ...(options.nightWaveLadder === undefined
        ? {}
        : {
            atLeastByNight: [...options.nightWaveLadder.byNight],
            halfNightExtra: options.nightWaveLadder.halfNightExtra,
          }),
      ...(options.nightWaveReplace === undefined
        ? {}
        : {
            replace: {
              ...options.nightWaveReplace,
              afterSeconds: [...options.nightWaveReplace.afterSeconds] as [number, number],
            },
          }),
    };
    const upPlayers = () => {
      const out: { eid: number; x: number; z: number; up: boolean }[] = [];
      for (const eid of players.values()) {
        if (Player.connected[eid] !== true) continue;
        const x = Transform.x[eid] as number;
        const z = Transform.z[eid] as number;
        out.push({ eid, x, z, up: isTargetable(c, eid) });
      }
      return out;
    };
    const tablesFor = (zoneId: string) =>
      (zones.get(zoneId)?.enemyTables ?? [])
        .map((id) => content.get(EnemyTableType, id))
        .filter((t) => t !== undefined);
    const zoneAt = (x: number, z: number) => (terrain ? terrain.zoneAt(x, z).id : null);
    mark = createMark({
      events,
      content,
      tick: () => tick,
      audience: (eid) => Player.playerId[eid],
      enemies: () =>
        ai.enemies().flatMap((eid) => {
          const v = ai.view(eid);
          if (!v) return [];
          return [
            {
              eid,
              enemyId: v.enemyId,
              state: v.state,
              target: v.target,
              x: Transform.x[eid] as number,
              z: Transform.z[eid] as number,
              defeated: Combat.state[eid]?.action === 'DEFEATED',
            },
          ];
        }),
      players: upPlayers,
      zoneAt,
      pois: options.world?.pois ?? [],
      waveSize: (total, n) => waveSize(waveRules, total, n),
      waveOff: () => (spawnsOn() ? null : 'ENEMY_SPAWNS_OFF'),
      phase: () => clock.state.phase,
    });
    const markRef = mark;
    waves = createWaves({
      rules: waveRules,
      rng: rootRng.fork('night-waves'),
      dt: DT,
      phase: () => clock.state.phase,
      night: () => clock.state.day,
      nightShare: () => {
        const { startedAtMs, endsAtMs } = clock.state;
        return endsAtMs > startedAtMs
          ? (tick * TICK_MS - startedAtMs) / (endsAtMs - startedAtMs)
          : 0;
      },
      nightLeft: () => Math.max(0, (clock.state.endsAtMs - tick * TICK_MS) / 1000),
      nightSeconds: () => Math.max(0, (tick * TICK_MS - clock.state.startedAtMs) / 1000),
      packsOn: options.nightWavePacks === true,
      enabled: spawnsOn,
      camp,
      players: () => upPlayers().filter((p) => p.up),
      tonight: () => markRef.tonight(),
      tablesFor,
      home: () => zoneAt(camp.x, camp.z),
      enemy: (enemyId) => content.get(EnemyType, enemyId),
      walkable: (x, z, maxDepth) => ai.grid.walkableAt(x, z, maxDepth),
      watched: (x, z) => ai.watched({ x, y: (physics.groundHeightAt(x, z) ?? 0) + 1, z }),
      sourceLight: (x, z) =>
        light.sourceLevelAt({ x, y: (physics.groundHeightAt(x, z) ?? 0) + 1, z }),
      insideFire: (x, z, bodyRadius) => fireBars(campfire?.zone() ?? null, true, x, z, bodyRadius),
      spawn: (enemyId, x, z, yaw) => sim.spawnEnemy(enemyId, { x, z }, yaw),
      despawn: (eid) => sim.despawnCombatant(eid),
      summon: (eid, x, z) => ai.summon(eid, x, z),
      sendTo: (eid, x, z) => ai.setHome(eid, x, z),
      alive: (eid) => ai.has(eid) && Combat.state[eid]?.action !== 'DEFEATED',
      exists: (eid) => ai.has(eid),
      position: (eid) =>
        ai.has(eid) ? { x: Transform.x[eid] as number, z: Transform.z[eid] as number } : null,
      peaceEnds: () => ai.peaceEnds(),
      anyDown: () => upPlayers().some((p) => !p.up),
    });
    ai.useSpawner(waves.spawner);
  }

  // A beaten player is let be for a while (#394).
  if (downed && (deathRules.winnersLeave || deathRules.peaceSeconds > 0)) {
    ai.useSpawner(
      createMercy({
        rules: deathRules,
        events,
        dt: DT,
        ai,
        camp: { ...DEFAULT_CRAFTING.campfire, ...options.config?.crafting?.campfire },
        roams: (eid) => spawnedByZone.has(eid) || waves?.members().includes(eid) === true,
        enemy: (eid) => {
          const enemyId = ai.view(eid)?.enemyId;
          return enemyId === undefined ? undefined : content.get(EnemyType, enemyId);
        },
        players: () => {
          const out: { x: number; z: number }[] = [];
          for (const eid of players.values()) {
            if (Player.connected[eid] !== true) continue;
            out.push({ x: Transform.x[eid] as number, z: Transform.z[eid] as number });
          }
          return out;
        },
        position: (eid) =>
          ai.has(eid) && Combat.state[eid]?.action !== 'DEFEATED'
            ? { x: Transform.x[eid] as number, z: Transform.z[eid] as number }
            : null,
        walkable: (x, z, maxDepth) => ai.grid.walkableAt(x, z, maxDepth),
        watched: (x, z) => ai.watched({ x, y: (physics.groundHeightAt(x, z) ?? 0) + 1, z }),
        despawn: (eid) => {
          spawnedByZone.delete(eid);
          sim.despawnCombatant(eid);
        },
        sentAway: (eid, tick) => waves?.sentAway(eid, tick),
      }),
    );
  }

  // Wild chihuahua encounters (#64).
  const wildTemplate = content.require(EnemyType, preset.chihuahuaEncounters.body);
  const chihuahuaTypes = content.all(ChihuahuaType);
  function spawnWild(type: ChihuahuaDef, at: { x: number; y?: number; z: number }, yaw: number) {
    const { yieldShare } = preset.chihuahuaEncounters;
    // Drawn as a chihuahua, not as an enemy (#64).
    const eid = spawnBody(wildBody(wildTemplate, type, yieldShare), at, yaw, 'CHIHUAHUA');
    // Hurt, it yields: no blow takes it lower.
    Health.floor[eid] = type.baseStats.health * yieldShare;
    return eid;
  }
  const encounters = createEncounters({
    rng: rootRng.fork('chihuahua-encounters'),
    get config() {
      return preset.chihuahuaEncounters;
    },
    dt: DT,
    events,
    types: chihuahuaTypes,
    zone: (id) => zones.get(id),
    // No weather or story flags yet: rules that need them wait for those systems.
    world: () => ({ phase: clock.state.phase, conditions: [], flags: new Set<string>() }),
    day: () => clock.state.day,
    newGameSeconds: () => (options.start ? null : (tick * TICK_MS) / 1000),
    enabled: () => options.chihuahuaEncounters ?? preset.chihuahuaEncounters.enabled,
    players: () => {
      const out: EncounterPlayer[] = [];
      for (const [id, eid] of players) {
        if (Player.connected[eid] !== true) continue;
        out.push({
          id,
          eid,
          x: Transform.x[eid] as number,
          z: Transform.z[eid] as number,
          sprinting: c.Mover.mode[eid] === 'SPRINT',
          // Down or dead: its encounter waits for it, but it startles nothing.
          down: !isTargetable(c, eid),
        });
      }
      return out;
    },
    zoneAt: (x, z) => (terrain ? terrain.zoneAt(x, z).id : null),
    walkable: (x, z) => ai.grid.walkableAt(x, z, wildTemplate.ai.maxWadeDepth),
    watched: (x, z) => ai.watched({ x, y: (physics.groundHeightAt(x, z) ?? 0) + 0.3, z }),
    spawn: (type, x, z, yaw) => spawnWild(type, { x, z }, yaw),
    despawn: (eid) => sim.despawnCombatant(eid),
    position: (eid) =>
      ai.view(eid) && Combat.state[eid]
        ? {
            x: Transform.x[eid] as number,
            y: Transform.y[eid] as number,
            z: Transform.z[eid] as number,
          }
        : null,
    yielded: (eid) => (Health.current[eid] ?? 0) <= (Health.floor[eid] ?? 0) + 1e-6,
    provoked: (eid) => ai.provoked(eid),
    provoke: (eid, by) => ai.provoke(eid, by),
  });

  // Recruiting them, and each player's party (#64).
  const party = createPartyStore({
    events,
    tick: () => tick,
    // Who counts in a party changed: its owner's stats follow in the same tick (#458).
    onChanged: (playerId) => {
      const eid = players.get(playerId);
      if (eid !== undefined) equipment.refreshStats(eid);
    },
  });
  const nameFilter = createNameFilter(content.all(NameFilterType)[0]!);
  const recruitment = createRecruitment({
    events,
    tick: () => tick,
    dt: DT,
    config: () => preset.chihuahuaEncounters.recruit,
    yieldShare: () => preset.chihuahuaEncounters.yieldShare,
    types: new Map(chihuahuaTypes.map((t) => [t.id, t])),
    encounters,
    party,
    names: nameFilter,
    day: () => clock.state.day,
    playerIdOf: (eid) => Player.playerId[eid],
    entityOf: (id) => {
      const eid = players.get(id);
      return eid !== undefined && Player.connected[eid] === true ? eid : undefined;
    },
    players: () =>
      [...players]
        .filter(([, eid]) => Player.connected[eid] === true && isTargetable(c, eid))
        .map(([id, eid]) => ({
          id,
          eid,
          x: Transform.x[eid] as number,
          z: Transform.z[eid] as number,
        })),
    position: (eid) =>
      Transform.x[eid] === undefined
        ? null
        : {
            x: Transform.x[eid] as number,
            y: Transform.y[eid] as number,
            z: Transform.z[eid] as number,
          },
    up: (eid) => isTargetable(c, eid),
    yielded: (eid) =>
      Health.floor[eid] !== undefined &&
      (Health.current[eid] ?? 0) <= (Health.floor[eid] ?? 0) + 1e-6,
    health: (eid) => ({ current: Health.current[eid] ?? 0, max: Health.max[eid] ?? 0 }),
    setHealth(eid, current, max) {
      Health.current[eid] = current;
      Health.max[eid] = max;
      if (Health.floor[eid] !== undefined) {
        Health.floor[eid] = max * preset.chihuahuaEncounters.yieldShare;
      }
    },
    lit: (eid) => light.isInLight(eid),
    observedBy: (eid) => sim.observedBy(eid),
    watch: (eid) =>
      observation.watch(eid, {
        height: wildTemplate.body.height * 0.6,
        radius: wildTemplate.body.radius,
        top: wildTemplate.body.height * 0.4,
      }),
    count: (eid, itemId) => {
      const inv = Inventory.state[eid];
      return inv ? countItem(inv, itemId) : 0;
    },
    take(eid, items) {
      const inv = Inventory.state[eid];
      if (!inv || items.some((i) => countItem(inv, i.itemId) < i.count)) return false;
      for (const i of items) removeItem(inv, i.itemId, i.count);
      inventory.announce(eid, 'REMOVED');
      return true;
    },
    awardXp: (eid, rarity) => void progression.awardRecruitment(eid, rarity),
    beginChannel: (eid, dog) => interactions.begin(eid, { kind: 'CHIHUAHUA', id: dog }),
    channelDog: (eid) => {
      const target = interactions.channelOf(eid)?.target;
      return target?.kind === 'CHIHUAHUA' ? target.id : undefined;
    },
    ai,
    spawnEnemy: (id, at, yaw) => sim.spawnEnemy(id, at, yaw),
    walkable: (x, z) => ai.grid.walkableAt(x, z, wildTemplate.ai.maxWadeDepth),
    rng: rootRng.fork('chihuahua-recruitment'),
  });
  interactions.register(recruitment.provider);
  Object.assign(intentHandlers, recruitment.intents);

  /** Where a chihuahua's body may stand beside `from`: walkable, in reach, out of the fire, clear. */
  function crewClear(x: number, z: number, from: { x: number; z: number }): boolean {
    const depth = wildTemplate.ai.maxWadeDepth;
    if (terrain && !terrain.isInBounds(x, z)) return false;
    // Props, walls and steep or deep ground are solid on the AI's grid, and a wall between
    // them and its owner is in the way.
    if (!ai.grid.walkableAt(x, z, depth)) return false;
    if (!ai.grid.lineClear(from.x, from.z, x, z, depth)) return false;
    // Not in the fire.
    const fire = craftingConfig.campfire;
    if (Math.hypot(x - fire.x, z - fire.z) < fire.radius + DISMISS_BODY_ROOM) return false;
    // Not inside another body (a player, a creature, another chihuahua).
    for (const eid of query(world, [c.Combat])) {
      const bx = Transform.x[eid];
      if (bx === undefined) continue;
      const bz = Transform.z[eid] as number;
      if (Math.hypot(x - bx, z - bz) < DISMISS_BODY_ROOM) return false;
    }
    return true;
  }

  // What a crew gives its owner, and dismissing a member to the forest (#458).
  const crew = createCrew({
    party,
    rules: () => preset.chihuahuaEncounters.crew,
    clear: (x, z, from) => crewClear(x, z, from),
    types: new Map(chihuahuaTypes.map((t) => [t.id, t])),
    playerIdOf: (eid) => Player.playerId[eid],
    positionOf: (eid) =>
      Transform.x[eid] === undefined
        ? null
        : {
            x: Transform.x[eid],
            z: Transform.z[eid] as number,
            yaw: Transform.yaw[eid] as number,
          },
    takeBody: (playerId, instanceId) => crewMembers?.take(playerId, instanceId) ?? null,
    release: (type, at, yaw, owner, from) => {
      const dog = spawnWild(type, at, yaw);
      encounters.adopt(dog, type.id, tick);
      // It walks off, away from its owner, to the first walkable spot out there; once it is out
      // of sight (or after a while) it is gone, and it keeps away from them until tomorrow.
      const away = Math.atan2(at.z - from.z, at.x - from.x);
      const walk = preset.chihuahuaEncounters.crew.dismissWalkMetres;
      for (let i = 0; i < 8; i++) {
        const turn = away + (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 4);
        const x = from.x + Math.cos(turn) * walk;
        const z = from.z + Math.sin(turn) * walk;
        if (!ai.grid.walkableAt(x, z, wildTemplate.ai.maxWadeDepth)) continue;
        ai.setHome(dog, x, z);
        break;
      }
      encounters.leave(dog, owner, tick);
    },
  });
  crewModifiers = crew.modifiers;
  Object.assign(intentHandlers, crew.intents);

  // The crew in the world (#465): a body beside its owner for every member not taken.
  const companions = createCompanions({
    party,
    types: new Map(chihuahuaTypes.map((t) => [t.id, t])),
    rules: () => {
      const rules = preset.chihuahuaEncounters.crew.inWorld;
      return options.crewInWorld === undefined ? rules : { ...rules, enabled: options.crewInWorld };
    },
    dt: DT,
    owners: () => {
      const out: CrewOwner[] = [];
      for (const [playerId, eid] of players) {
        const here = Player.connected[eid] === true && Transform.x[eid] !== undefined;
        out.push({
          playerId,
          eid,
          at: here
            ? {
                x: Transform.x[eid] as number,
                z: Transform.z[eid] as number,
                yaw: Transform.yaw[eid] as number,
              }
            : null,
        });
      }
      return out;
    },
    clear: (x, z, from) => crewClear(x, z, from),
    spawn: (type, at, yaw) =>
      spawnBody(
        memberBody(
          wildTemplate,
          type,
          PLAYER_FACTION,
          preset.chihuahuaEncounters.crew.inWorld.damageShare,
        ),
        at,
        yaw,
        'CHIHUAHUA',
      ),
    despawn: (eid) => sim.despawnCombatant(eid),
    place: (eid, x, z, yaw) => {
      const y = physics.groundHeightAt(x, z) ?? 0;
      setVec3(Transform, eid, x, y, z);
      Transform.yaw[eid] = yaw;
      physics.setCharacterPosition(eid, { x, y, z });
    },
    position: (eid) =>
      ai.has(eid) && Transform.x[eid] !== undefined
        ? { x: Transform.x[eid], z: Transform.z[eid] as number }
        : null,
    emit: (e) => events.emit(e),
    yaw: (eid) => Transform.yaw[eid] ?? 0,
    alertTo: (eid) => ai.alertTo(eid),
    glimpsed: (eid) => ai.glimpsed(eid),
    edgeWatch: (eid) => ai.edgeWatch(eid),
    ownerSees: (owner, eid) => observation.sees(owner, eid),
    fighting: (eid) => {
      const state = ai.view(eid)?.state;
      return state === 'CHASE' || state === 'ATTACK';
    },
    lead: (eid, owner, follow) => ai.lead(eid, owner, follow),
    order: (eid, order) => ai.order(eid, order),
    camp: () => campfire?.zone() ?? null,
    isThreat: (owner, foe) =>
      isTargetable(c, foe) &&
      hostile(c, owner, foe) &&
      ai.crewMayFight(foe) &&
      Combat.state[foe]?.action !== 'DEFEATED',
    playerIdOf: (eid) => Player.playerId[eid],
  });
  crewMembers = companions;
  Object.assign(intentHandlers, companions.intents);
  if (options.scares) {
    const trunks = (staticData.primitives ?? []).flatMap((p) => {
      const upright = !p.rotation || Math.abs(p.rotation.x) + Math.abs(p.rotation.z) < 0.05;
      const r = p.shape.type === 'CYLINDER' || p.shape.type === 'CAPSULE' ? p.shape.radius : null;
      if (r !== null) return upright ? [{ x: p.position.x, z: p.position.z, r }] : [];
      // Rocks and props (#505), by size and not by name: high and wide enough from every side.
      return p.shape.type === 'HULL' ? hullCover(p, (x, z) => physics.groundHeightAt(x, z)) : [];
    });
    const lit = (x: number, z: number, r: number) =>
      fireBars(campfire?.zone() ?? null, true, x, z, r);
    const scares = createScares({
      rng: rootRng.fork('scares'),
      hz: SERVER_TICK_HZ,
      scares: content
        .all(ScareType)
        .filter((s) => !Array.isArray(options.scares) || options.scares.includes(s.id)),
      trunks,
      players: () =>
        [...players.values()]
          .filter((eid) => Player.connected[eid] === true && isTargetable(c, eid))
          .map((eid) => ({
            eid,
            x: Transform.x[eid] as number,
            z: Transform.z[eid] as number,
            yaw: (Look.yaw[eid] ?? Transform.yaw[eid] ?? 0) as number,
            health: (Health.current[eid] ?? 0) / Math.max(1e-6, Health.max[eid] ?? 1),
            fighting: ai.enemyIds().some(({ entity }) => {
              const v = ai.view(entity);
              return v?.target === eid && (v.state === 'CHASE' || v.state === 'ATTACK');
            }),
            atFire: lit(Transform.x[eid] as number, Transform.z[eid] as number, 3),
          })),
      phase: () => clock.state.phase,
      body: (enemyId) => content.require(EnemyType, enemyId).body,
      // The whole of its body out of sight (#491: never in the picture).
      seen: (x, z, enemyId) => {
        const { radius, height } = content.require(EnemyType, enemyId).body;
        const y = (physics.groundHeightAt(x, z) ?? 0) + height / 2;
        return ai.watched({ x, y, z, radius, top: height / 2 });
      },
      kindOf: (eid) => (ai.has(eid) ? (ai.view(eid)?.enemyId ?? null) : null),
      standable: (x, z) => ai.grid.walkableAt(x, z, 0),
      // Found on the nav grid, as its chase would be (#505).
      reachable: (x, z, toX, toZ, enemyId) =>
        findPath(
          ai.grid,
          { x, z },
          { x: toX, z: toZ },
          content.require(EnemyType, enemyId).ai.maxWadeDepth,
          SCARE_PATH_NODES,
        )?.complete === true,
      inFirelight: (x, z) => lit(x, z, 0.5),
      everSpawned: (enemyId) => (kindsMet.get(enemyId) ?? 0) > 0,
      day: () => clock.state.day,
      position: (eid) =>
        ai.has(eid) ? { x: Transform.x[eid] as number, z: Transform.z[eid] as number } : null,
      waiting: (eid) => ai.has(eid) && ai.view(eid)?.state === 'WAIT',
      spawn: (enemyId, x, z, yaw) => sim.spawnEnemy(enemyId, { x, z }, yaw),
      lieInWait: (eid, def, player, cover) =>
        ai.lieInWait(eid, {
          cover,
          scareId: def.id,
          player,
          within: def.within,
          whenLit: def.whenLit,
          beatMs: def.beatMs,
          picture: def.picture ?? null,
          ...(def.fairMs === undefined ? {} : { fairMs: def.fairMs }),
        }),
      remove: (eid) => {
        // Taken away unseen: as if it had not been.
        const kind = ai.has(eid) ? (ai.view(eid)?.enemyId ?? null) : null;
        if (kind !== null) kindsMet.set(kind, Math.max(0, (kindsMet.get(kind) ?? 0) - 1));
        sim.despawnCombatant(eid);
      },
      started: (scareId, eid, player, at) =>
        events.emit({
          type: 'SCARE_STARTED',
          tick,
          scareId,
          entityId: eid,
          playerId: player,
          position: at,
        }),
    });
    scaresNow = scares;
    ai.useSpawner((t) => scares.tick(t));
  }
  // Trials first: a duel's yield is a win before encounters see a retreat.
  ai.useSpawner((t) => {
    recruitment.step(t);
    encounters.step(t);
    companions.step(t);
  });
  return sim;
}

/**
 * A solid shape as cover for a staged scare (#505), or nothing if it is too low or too narrow: its
 * middle, the radius round it a body stands outside, and its narrowest width over eight
 * directions.
 */
function hullCover(
  p: StaticPrimitive,
  groundAt: (x: number, z: number) => number | null,
): { x: number; z: number; r: number; w: number }[] {
  if (p.shape.type !== 'HULL') return [];
  const q = p.rotation ?? { x: 0, y: 0, z: 0, w: 1 };
  const pts: { x: number; y: number; z: number }[] = [];
  const v = p.shape.points;
  for (let i = 0; i + 2 < v.length; i += 3) {
    const [px, py, pz] = [v[i]!, v[i + 1]!, v[i + 2]!];
    // Rotate by the unit quaternion: v + 2w(q×v) + 2q×(q×v).
    const cx = q.y * pz - q.z * py;
    const cy = q.z * px - q.x * pz;
    const cz = q.x * py - q.y * px;
    pts.push({
      x: p.position.x + px + 2 * (q.w * cx + (q.y * cz - q.z * cy)),
      y: p.position.y + py + 2 * (q.w * cy + (q.z * cx - q.x * cz)),
      z: p.position.z + pz + 2 * (q.w * cz + (q.x * cy - q.y * cx)),
    });
  }
  if (pts.length === 0) return [];
  const mx = pts.reduce((n, a) => n + a.x, 0) / pts.length;
  const mz = pts.reduce((n, a) => n + a.z, 0) / pts.length;
  const top = Math.max(...pts.map((a) => a.y));
  const r = Math.max(...pts.map((a) => Math.hypot(a.x - mx, a.z - mz)));
  // The ground round it, not under it: straight down at its middle finds its own top.
  const around = [0, 1, 2, 3].map((k) => {
    const a = (k * Math.PI) / 2;
    return groundAt(mx + Math.cos(a) * (r + 0.5), mz + Math.sin(a) * (r + 0.5));
  });
  const known = around.filter((y): y is number => y !== null);
  const ground = known.length > 0 ? Math.min(...known) : Math.min(...pts.map((a) => a.y));
  if (top - ground < COVER_MIN_HEIGHT) return [];
  let w = Infinity;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 8;
    const [dx, dz] = [Math.cos(a), Math.sin(a)];
    let lo = Infinity;
    let hi = -Infinity;
    for (const pt of pts) {
      const d = pt.x * dx + pt.z * dz;
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
    w = Math.min(w, hi - lo);
  }
  if (w < COVER_MIN_WIDTH) return [];
  return [{ x: mx, z: mz, r, w }];
}
