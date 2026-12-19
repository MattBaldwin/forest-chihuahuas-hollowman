import {
  MAX_PLAYERS,
  SERVER_TICK_HZ,
  TICK_MS,
  type EntityId,
  type EntityState,
  type GameMode,
  type InputCommand,
  type Phase,
  type WorldSnapshot,
} from '@fch/protocol';
import { createRng, type Seed } from '@fch/shared';
import { addComponent, addEntity, createWorld, query, removeEntity } from 'bitecs';
import { createComponents, setVec3 } from './components';
import { EventBus } from './events';
import { SYSTEMS } from './systems';
import { sortSystems, type SimContext, type SimWorld, type SystemDef } from './systems/types';

export interface SimOptions {
  seed: Seed;
  mode: GameMode;
  /** Override the system list (tests). Defaults to every registered system. */
  systems?: readonly SystemDef[];
}

export interface AddPlayerOptions {
  displayName: string;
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
  hasPlayer(playerId: string): boolean;
  playerEntity(playerId: string): EntityId | undefined;
  /** Last input seq applied for the player (0 if none). */
  lastProcessedInput(playerId: string): number;
  snapshot(): WorldSnapshot;
}

/** Never run more than this many ticks in one `step()` (avoid a spiral of death after a stall). */
export const MAX_TICKS_PER_STEP = 5;
/** Inputs buffered beyond this per player are dropped (oldest first). */
export const MAX_QUEUED_INPUTS = 32;

const DT = 1 / SERVER_TICK_HZ;

export function createSim(options: SimOptions): Sim {
  const c = createComponents();
  const { Kind, Player, PlayerInput, Transform, Velocity } = c;
  const world: SimWorld = createWorld({ c });
  const events = new EventBus();
  const rootRng = createRng(options.seed);
  const systems = sortSystems(options.systems ?? SYSTEMS);
  const runners = systems.map((s) => s.setup({ rng: rootRng.fork(`system:${s.name}`), world }));
  const players = new Map<string, EntityId>();
  const inputQueues = new Map<number, InputCommand[]>();
  let tick = 0;
  let accumulator = 0;
  const phase: Phase = 'DAY';

  function tickOnce(): void {
    tick += 1;
    const ctx: SimContext = { world, c, mode: options.mode, tick, dt: DT, events, inputQueues };
    for (const run of runners) run(ctx);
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
      const cmd = PlayerInput.current[eid];
      state.player = {
        playerId: Player.playerId[eid] as string,
        displayName: Player.displayName[eid] as string,
        connected: Player.connected[eid] as boolean,
        pitch: cmd?.pitch ?? 0,
        grounded: true,
        movement: 'IDLE',
      };
    }
    return state;
  }

  const sim: Sim = {
    seed: options.seed,
    mode: options.mode,
    events,
    systemNames: systems.map((s) => s.name),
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
      if (eid === undefined) return;
      const queue = inputQueues.get(eid) ?? [];
      if (cmd.seq <= (PlayerInput.lastSeq[eid] ?? 0) || queue.some((c) => c.seq === cmd.seq)) {
        return;
      }
      queue.push(cmd);
      queue.sort((a, b) => a.seq - b.seq);
      if (queue.length > MAX_QUEUED_INPUTS) queue.splice(0, queue.length - MAX_QUEUED_INPUTS);
      inputQueues.set(eid, queue);
    },

    addPlayer(playerId, { displayName }) {
      if (players.has(playerId)) throw new Error(`Player "${playerId}" is already in the sim`);
      if (players.size >= MAX_PLAYERS) throw new Error('Sim is full');
      const eid = addEntity(world);
      for (const c of [Kind, Transform, Velocity, Player, PlayerInput]) addComponent(world, eid, c);
      Kind.value[eid] = 'PLAYER';
      // Spawn around the camp centre in join order, so players do not overlap.
      const slot = players.size;
      const angle = (slot / MAX_PLAYERS) * Math.PI * 2;
      setVec3(Transform, eid, Math.cos(angle) * 2, 0, Math.sin(angle) * 2);
      Transform.yaw[eid] = 0;
      setVec3(Velocity, eid, 0, 0, 0);
      Player.playerId[eid] = playerId;
      Player.displayName[eid] = displayName;
      Player.connected[eid] = true;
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
      for (const store of [Transform, Velocity, Player, PlayerInput, Kind]) {
        for (const field of Object.values(store) as unknown[][]) field[eid] = undefined;
      }
      removeEntity(world, eid);
      events.emit({ type: 'PLAYER_LEFT', tick, playerId, entityId: eid });
    },

    hasPlayer: (playerId) => players.has(playerId),
    playerEntity: (playerId) => players.get(playerId),
    lastProcessedInput(playerId) {
      const eid = players.get(playerId);
      return eid === undefined ? 0 : (PlayerInput.lastSeq[eid] ?? 0);
    },

    snapshot() {
      const entities: Record<EntityId, EntityState> = {};
      const eids = [...query(world, [Kind])].sort((a, b) => a - b);
      for (const eid of eids) entities[eid] = snapshotEntity(eid);
      return { tick, timeMs: tick * TICK_MS, phase, entities };
    },
  };
  return sim;
}
