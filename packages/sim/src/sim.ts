import {
  MAX_PLAYERS,
  SERVER_TICK_HZ,
  sanitizeAppearance,
  type Appearance,
  TICK_MS,
  type EntityId,
  type EntityState,
  type EquipmentState,
  type Intent,
  type InventoryState,
  type GameMode,
  type InputCommand,
  type MovementMode,
  type Phase,
  type SimEvent,
  type WorldSnapshot,
} from '@fch/protocol';
import type { ContentRegistry } from '@fch/content';
import { createRng, type Seed } from '@fch/shared';
import { TerrainQueries, worldColliders, type WorldData, type ZoneLayout } from '@fch/worldgen';
import { addComponent, addEntity, createWorld, hasComponent, query, removeEntity } from 'bitecs';
import { createComponents, setVec3 } from './components';
import { defaultContent, gearLookup, itemLookup, statItemLookup } from './content';
import { createEquipmentActions } from './equipment/actions';
import { DEFAULT_EQUIPMENT, type EquipmentConfig } from './equipment/config';
import type { CharacterStats } from './equipment/stats';
import { EventBus } from './events';
import type { IntentHandlers, IntentOutcome } from './intents';
import { createInventoryActions } from './inventory/actions';
import { DEFAULT_INVENTORY, type InventoryConfig } from './inventory/config';
import { createInventory } from './inventory/inventory';
import { createResourcePools } from './inventory/resources';
import { DEFAULT_MOVEMENT, type MovementConfig } from './movement';
import { PhysicsWorld } from './physics/physics-world';
import { initPhysics, type InitPhysicsOptions } from './physics/rapier';
import { FLAT_GROUND, type StaticWorldData } from './physics/static-world';
import type { SimProfiler } from './profiling';
import { SYSTEMS } from './systems';
import {
  sortSystems,
  type SimConfig,
  type SimContext,
  type SimWorld,
  type SystemDef,
} from './systems/types';

export interface SimOptions {
  seed: Seed;
  mode: GameMode;
  /** Override the system list (tests). Defaults to every registered system. */
  systems?: readonly SystemDef[];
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
  };
  /** Validated game content. Defaults to every definition in `@fch/content`. */
  content?: ContentRegistry;
  /**
   * Time each system on every tick (#156). Optional and observational: it never changes what a
   * tick does. Without it, `tickOnce()` takes no timings at all.
   */
  profiler?: SimProfiler;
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
  /** Seq of the last applied input. */
  lastSeq: number;
  /** The command currently in effect (repeated while no newer one arrives). */
  current: InputCommand | undefined;
}

export interface Sim {
  readonly seed: Seed;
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
  /** Overwrite the player's motion state (teleports the capsule, drops queued inputs). */
  setPlayerMotion(playerId: string, state: PlayerMotionState): void;
  snapshot(): WorldSnapshot;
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
  /** A copy of the player's equipment, or undefined if not in the sim. */
  getEquipment(playerId: string): EquipmentState | undefined;
  /** A copy of the player's stats after equipment, or undefined if not in the sim. */
  getStats(playerId: string): CharacterStats | undefined;
  /**
   * The player's full equipment and stats as an `EQUIPMENT_CHANGED` event with reason `SYNC`,
   * addressed to them. Not emitted: adapters send it on join, reconnect or reload.
   */
  equipmentSync(playerId: string): SimEvent | undefined;
  /** Free the physics world. The sim must not be used afterwards. */
  dispose(): void;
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
  ];
  const world: SimWorld = createWorld({ c });
  const events = new EventBus();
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
  };
  const content = options.content ?? defaultContent();
  const rootRng = createRng(options.seed);
  const prebuilt = options.staticPhysics;
  if (prebuilt && prebuilt.world !== options.world) {
    throw new Error('createSim: staticPhysics was built from another world');
  }
  const physics = prebuilt?.physics ?? new PhysicsWorld(DT);
  const terrain = prebuilt?.terrain ?? (options.world ? new TerrainQueries(options.world) : null);
  if (!prebuilt) {
    physics.addStaticWorld(
      options.world ? worldColliders(options.world) : (options.staticWorld ?? FLAT_GROUND),
    );
  }
  physics.step(); // build the query pipeline so spawn raycasts see static geometry
  const systems = sortSystems(options.systems ?? SYSTEMS);
  const runners = systems.map((s) =>
    s.setup({ rng: rootRng.fork(`system:${s.name}`), world, physics }),
  );
  const players = new Map<string, EntityId>();
  const inputQueues = new Map<number, InputCommand[]>();
  let tick = 0;
  let nextInstanceId = 1;
  const inventory = createInventoryActions({
    world,
    c,
    events,
    tick: () => tick,
    content,
    items: itemLookup(content),
    pools: createResourcePools(c),
    nextInstanceId: () => nextInstanceId++,
  });
  const equipment = createEquipmentActions({
    c,
    events,
    tick: () => tick,
    gear: gearLookup(content),
    statItems: statItemLookup(content),
    statRules: config.equipment.statRules,
    nextInstanceId: () => nextInstanceId++,
    inventoryChanged: (eid, reason) => inventory.announce(eid, reason),
  });
  /** In-game intent handlers from every feature. A new feature adds one spread here. */
  const intentHandlers: IntentHandlers = { ...inventory.intents, ...equipment.intents };
  let accumulator = 0;
  const phase: Phase = 'DAY';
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
    };
    if (!profiler || profiler.enabled === false) {
      for (const run of runners) run(ctx);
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
    }
    if (hasComponent(world, eid, WorldItem)) {
      state.item = {
        itemId: WorldItem.itemId[eid] as string,
        count: WorldItem.count[eid] as number,
      };
    }
    return state;
  }

  const sim: Sim = {
    seed: options.seed,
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
      // Spawn around the camp centre in join order, so players do not overlap.
      const slot = players.size;
      const angle = (slot / MAX_PLAYERS) * Math.PI * 2;
      const sx = Math.cos(angle) * 2;
      const sz = Math.sin(angle) * 2;
      const sy = (physics.groundHeightAt(sx, sz) ?? 0) + 0.05;
      setVec3(Transform, eid, sx, sy, sz);
      physics.addCharacter(eid, { x: sx, y: sy, z: sz });
      CharacterBody.grounded[eid] = false;
      Look.yaw[eid] = 0;
      Look.pitch[eid] = 0;
      Mover.mode[eid] = 'IDLE';
      Mover.prevButtons[eid] = 0;
      Stamina.max[eid] = config.movement.staminaMax;
      Stamina.current[eid] = config.movement.staminaMax;
      Stamina.sinceDrain[eid] = 0;
      Stamina.exhausted[eid] = false;
      Inventory.state[eid] = createInventory(config.inventory.playerSlots);
      equipment.init(eid);
      Transform.yaw[eid] = 0;
      setVec3(Velocity, eid, 0, 0, 0);
      Player.playerId[eid] = playerId;
      Player.displayName[eid] = displayName;
      Player.connected[eid] = true;
      Player.appearance[eid] = sanitizeAppearance(appearance);
      PlayerInput.current[eid] = undefined;
      PlayerInput.lastSeq[eid] = 0;
      players.set(playerId, eid);
      events.emit({ type: 'PLAYER_JOINED', tick, playerId, entityId: eid });
      return eid;
    },

    removePlayer(playerId) {
      const eid = players.get(playerId);
      if (eid === undefined) return;
      players.delete(playerId);
      inputQueues.delete(eid);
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
        lastSeq: PlayerInput.lastSeq[eid] as number,
        current: PlayerInput.current[eid],
      };
    },

    setPlayerMotion(playerId, m) {
      const eid = players.get(playerId);
      if (eid === undefined) return;
      setVec3(Transform, eid, m.x, m.y, m.z);
      Transform.yaw[eid] = m.yaw;
      Look.yaw[eid] = m.yaw;
      Look.pitch[eid] = m.pitch;
      setVec3(Velocity, eid, m.vx, m.vy, m.vz);
      CharacterBody.grounded[eid] = m.grounded;
      Mover.mode[eid] = m.mode;
      Stamina.current[eid] = m.stamina;
      Stamina.sinceDrain[eid] = m.sinceDrain;
      Stamina.exhausted[eid] = m.exhausted;
      Mover.prevButtons[eid] = m.prevButtons;
      PlayerInput.lastSeq[eid] = m.lastSeq;
      PlayerInput.current[eid] = m.current;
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

    snapshot() {
      const entities: Record<EntityId, EntityState> = {};
      const eids = [...query(world, [Kind])].sort((a, b) => a - b);
      for (const eid of eids) entities[eid] = snapshotEntity(eid);
      return { tick, timeMs: tick * TICK_MS, phase, entities };
    },

    dispose() {
      physics.dispose();
    },
  };
  return sim;
}
