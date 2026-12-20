import {
  MAX_PLAYERS,
  NO_INTEREST,
  PROTOCOL_VERSION,
  RosterTracker,
  SERVER_TICK_HZ,
  SnapshotStream,
  TICK_MS,
  eventsFor,
  playerMotion,
  sanitizeInputBatch,
  wireFrame,
  type Appearance,
  type ClientMessage,
  type IntentResultMessage,
  type ServerMessage,
} from '@fch/protocol';
import type {
  createSim as CreateSim,
  Sim,
  StaticWorldData,
  TickProfiler as TickProfilerClass,
  TickTimingSummary,
} from '@fch/sim';
import type { WorldData } from '@fch/worldgen';
import { TickClock } from '../engine/tick-clock';
import { botInput } from '../scenes/test-bots';
import { SPAR_FACTION, SPAR_TEEN_ID, sparButtons, sparSpawns, type SparRole } from './sparring';

export interface LocalGameOptions {
  seed: string;
  displayName: string;
  appearance?: Appearance;
  /**
   * The generated world (from `seed`), or a function that generates it when the game starts (the
   * sim worker's way: the page never posts world data to it, #161). Takes precedence over
   * `staticWorld`.
   */
  world?: WorldData | (() => WorldData);
  /** Collision geometry without a generated world (tests). */
  staticWorld?: StaticWorldData;
  /** Scripted test bots (the test scene uses MAX_PLAYERS − 1). */
  bots?: number;
  /** Looks for the bots, used in turn. */
  botAppearances?: readonly Appearance[];
  /**
   * Items given to the local player when the game starts. Test and preview builds only
   * (`?kit=1`, see `create-transport.ts`): nothing grants items in play yet, and the inventory
   * screen (#36) needs some to test and review.
   */
  starterKit?: readonly { itemId: string; count: number }[];
  /**
   * The sparring ground (`?spar=1`, dev and test builds only; see `sparring.ts`): scripted
   * fighters round the local player and, with `teenAppearance`, a sparring `TEEN` player.
   */
  sparring?: { teenAppearance?: Appearance };
}

/** The sim module's entry points the host needs (injected so the host stays testable). */
export interface SimModule {
  initSim(): Promise<void>;
  createSim: typeof CreateSim;
  /** Present to time ticks (#156); hosts given a `reportTimings` callback use it. */
  TickProfiler?: typeof TickProfilerClass;
}

/** Ticks per timing report: one a second. */
export const TIMING_REPORT_TICKS = SERVER_TICK_HZ;

export const LOCAL_PLAYER_ID = 'local';
/** Never catch up more than this many ticks at once (after a stall or a background tab). */
const MAX_TICKS_PER_UPDATE = 5;

/**
 * The single-player authority: owns a sim, ticks it on a timer at the server rate, and speaks
 * the same protocol messages as the Colyseus room. Runs inside the sim Web Worker; the client
 * talks to it only through `WorkerTransport`.
 */
export class LocalGameHost {
  private readonly options: LocalGameOptions;
  private readonly send: (message: ServerMessage) => void;
  private readonly now: () => number;
  private sim: Sim | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private readonly clock = new TickClock(SERVER_TICK_HZ);
  private readonly reportTimings: ((timings: TickTimingSummary) => void) | null;
  private profiler: TickProfilerClass | null = null;
  private profiling = false;
  /**
   * The same snapshot encoding as multiplayer (ADR 0027). Interest management is off: there is
   * no network to save, and single player draws remote entities only one tick behind.
   */
  private stream = new SnapshotStream({ interest: NO_INTEREST });
  private readonly roster = new RosterTracker();
  /** Send the player's exact motion (`MOTION`) before the next snapshot: at start and on RESYNC. */
  private resync = true;
  private entityId: number | undefined;
  /** While paused no tick runs, so nothing in the world moves (#36). Intents are still answered. */
  private paused = false;
  /** Sparring fighters (`?spar=1`) and how each is scripted. */
  private readonly sparring: { eid: number; role: SparRole; yaw: number }[] = [];

  /** `reportTimings`, when given, receives the sim's tick timings once a second (#156). */
  constructor(
    options: LocalGameOptions,
    send: (message: ServerMessage) => void,
    now: () => number = () => performance.now(),
    reportTimings?: (timings: TickTimingSummary) => void,
  ) {
    this.options = options;
    this.send = send;
    this.now = now;
    this.reportTimings = reportTimings ?? null;
  }

  private get bots(): number {
    return Math.min(this.options.bots ?? 0, MAX_PLAYERS - 1);
  }

  /** Create the sim and the local player, send WELCOME and a first snapshot, start ticking. */
  async start(simModule: SimModule, autoTick = true): Promise<void> {
    await simModule.initSim();
    if (this.reportTimings && simModule.TickProfiler) {
      this.profiler = new simModule.TickProfiler(this.now, TIMING_REPORT_TICKS);
      this.profiler.enabled = this.profiling;
    }
    const world =
      typeof this.options.world === 'function' ? this.options.world() : this.options.world;
    const sim = simModule.createSim({
      ...(this.profiler ? { profiler: this.profiler } : {}),
      seed: this.options.seed,
      mode: 'SINGLE_PLAYER',
      ...(world ? { world } : {}),
      ...(this.options.staticWorld ? { staticWorld: this.options.staticWorld } : {}),
    });
    this.sim = sim;
    const { displayName, appearance, botAppearances = [] } = this.options;
    const entityId = sim.addPlayer(LOCAL_PLAYER_ID, {
      displayName,
      ...(appearance ? { appearance } : {}),
    });
    for (const { itemId, count } of this.options.starterKit ?? []) {
      sim.giveItem(LOCAL_PLAYER_ID, itemId, count);
    }
    sim.events.drain(); // the sync below carries the kit
    for (let b = 1; b <= this.bots; b++) {
      const look = botAppearances[(b - 1) % Math.max(1, botAppearances.length)];
      sim.addPlayer(`bot-${b}`, { displayName: `bot-${b}`, ...(look ? { appearance: look } : {}) });
    }
    if (this.options.sparring) this.spawnSparring(sim, entityId);
    this.send({
      type: 'WELCOME',
      protocolVersion: PROTOCOL_VERSION,
      playerId: LOCAL_PLAYER_ID,
      entityId,
      mode: sim.mode,
      code: null,
      seed: this.options.seed,
      tick: sim.tick,
    });
    this.stream = new SnapshotStream({ viewer: entityId, interest: NO_INTEREST });
    this.entityId = entityId;
    this.roster.update(sim.snapshot());
    this.send(this.roster.full());
    this.publish();
    const sync = [
      sim.phaseSync(),
      sim.inventorySync(LOCAL_PLAYER_ID),
      sim.equipmentSync(LOCAL_PLAYER_ID),
      sim.progressionSync(LOCAL_PLAYER_ID),
    ].filter((e) => e !== undefined);
    if (sync.length > 0) this.send({ type: 'EVENTS', events: sync });
    this.last = this.now();
    if (autoTick) this.timer = setInterval(() => this.update(), TICK_MS / 2);
  }

  private spawnSparring(sim: Sim, entityId: number): void {
    const { teenAppearance } = this.options.sparring ?? {};
    const entities = sim.snapshot().entities;
    const local = entities[entityId]?.transform;
    if (!local) return;
    let teen = null;
    if (teenAppearance) {
      const id = sim.addPlayer(SPAR_TEEN_ID, {
        displayName: 'Sparring teen',
        appearance: teenAppearance,
      });
      teen = sim.snapshot().entities[id]?.transform ?? null;
    }
    for (const spawn of sparSpawns(local, teen)) {
      const eid = sim.spawnCombatant({
        faction: SPAR_FACTION,
        position: spawn.position,
        yaw: spawn.yaw,
        healthMax: spawn.healthMax,
        ...(spawn.stats ? { stats: spawn.stats } : {}),
      });
      this.sparring.push({ eid, role: spawn.role, yaw: spawn.yaw });
    }
    sim.events.drain();
  }

  /**
   * Pause or resume ticking (single player only; the inventory screen pauses the game, #36).
   * Intents are still handled while paused, so the inventory works, and their events are sent
   * at once. Resuming starts timing afresh, so the paused time is never caught up.
   */
  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (!paused) this.last = this.now();
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** Advance by the time elapsed since the last update (called by the timer, or by tests). */
  update(): void {
    const sim = this.sim;
    if (!sim || this.paused) return;
    const now = this.now();
    const dt = (now - this.last) / 1000;
    this.last = now;
    const ticks = Math.min(this.clock.advance(dt), MAX_TICKS_PER_UPDATE);
    for (let t = 0; t < ticks; t++) {
      // Bots get one scripted input per tick, so they move like real players.
      const tick = sim.tick + 1;
      for (let b = 1; b <= this.bots; b++) sim.applyInput(`bot-${b}`, botInput(b, tick, tick));
      for (const f of this.sparring) {
        sim.setCombatantControl(f.eid, { buttons: sparButtons(f.role, tick), yaw: f.yaw });
      }
      sim.tickOnce();
    }
    if (ticks > 0) this.publish();
    if (this.profiler?.enabled && this.profiler.recorded >= TIMING_REPORT_TICKS) {
      this.reportTimings?.(this.profiler.summary());
      this.profiler.reset();
    }
  }

  /**
   * Time the sim's ticks (and report them) only while the page's perf monitor is on (#156).
   * Off by default: the sim then runs its plain loop with no clock reads.
   */
  setProfiling(on: boolean): void {
    this.profiling = on;
    if (!this.profiler) return;
    this.profiler.enabled = on;
    this.profiler.reset();
  }

  /** A message from the client, exactly as the server would receive it. */
  receive(message: ClientMessage): void {
    const sim = this.sim;
    if (!sim) return;
    if (message.type === 'ACK') {
      this.stream.ack(message.tick);
    } else if (message.type === 'RESYNC') {
      this.resync = true;
    } else if (message.type === 'INPUT') {
      if (message.ackTick !== undefined) this.stream.ack(message.ackTick);
      for (const cmd of sanitizeInputBatch(message.commands)) sim.applyInput(LOCAL_PLAYER_ID, cmd);
    } else if (message.type === 'INTENT' && Number.isSafeInteger(message.requestId)) {
      // In-game intents go to the sim; always answer, so the client never waits (as the room does).
      const intent = message.intent as { type?: unknown } | null | undefined;
      const outcome =
        typeof intent?.type === 'string' ? sim.handleIntent(LOCAL_PLAYER_ID, message.intent) : null;
      const result: IntentResultMessage = {
        type: 'INTENT_RESULT',
        requestId: message.requestId,
        ok: outcome?.ok ?? false,
      };
      if (!outcome) result.reason = 'UNSUPPORTED_INTENT';
      else if (!outcome.ok) result.reason = outcome.reason;
      this.send(result);
      // Ticks send events with the next snapshot; while paused there is none, so send now.
      if (this.paused) this.sendEvents(sim);
    }
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.sim?.dispose();
    this.sim = null;
  }

  private publish(): void {
    const sim = this.sim;
    if (!sim) return;
    const snapshot = sim.snapshot();
    const roster = this.roster.update(snapshot);
    if (roster) this.send(roster);
    const bytes = this.stream.encode(wireFrame(snapshot), sim.lastProcessedInput(LOCAL_PLAYER_ID));
    if (bytes) {
      const found =
        this.resync && this.entityId !== undefined
          ? playerMotion(snapshot.entities[this.entityId])
          : null;
      const state = found ? sim.getPlayerMotion(LOCAL_PLAYER_ID) : undefined;
      // With the bookkeeping prediction cannot follow (a stagger, exhaustion; ADR 0031).
      const motion =
        found && state
          ? {
              ...found,
              combat: {
                action: state.combat.action,
                elapsed: state.combat.elapsed,
                duration: state.combat.duration,
              },
              exhausted: state.exhausted,
              sinceDrain: state.sinceDrain,
            }
          : null;
      if (motion) {
        this.resync = false;
        this.send({ type: 'MOTION', tick: snapshot.tick, motion });
      }
      this.send({ type: 'SNAPSHOT', bytes });
    }
    this.sendEvents(sim);
  }

  private sendEvents(sim: Sim): void {
    // Bots' private events (their inventories) are not the local player's to see.
    const events = eventsFor(sim.events.drain(), LOCAL_PLAYER_ID);
    if (events.length > 0) this.send({ type: 'EVENTS', events });
  }
}
