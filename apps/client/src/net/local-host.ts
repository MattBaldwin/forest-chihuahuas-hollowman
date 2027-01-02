import { type HideSpot, hideSpot, lowSpot, withHideLog, withLowLog } from './low-log';
import { SPAR_FLAT, sparContent } from './spar-content';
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
  type Phase,
  type ClientMessage,
  type IntentResultMessage,
  type ServerMessage,
} from '@fch/protocol';
import type {
  createSim as CreateSim,
  defaultContent as DefaultContent,
  startStateForScenario as StartStateForScenario,
  Sim,
  SimOptions,
  StaticWorldData,
  TickProfiler as TickProfilerClass,
  TickTimingSummary,
} from '@fch/sim';
import type { DeathRulesDef } from '@fch/content';
import { containerSites } from '@fch/sim/loot-sites';
import { sampleHeightmap, type WorldData, type WorldStamp } from '@fch/worldgen';
import { gameContent } from '../content';
import { MOON_TOWARDS } from '../engine/look/moon-towards';
import { TickClock } from '../engine/tick-clock';
import { botInput } from '../scenes/test-bots';
import { STALL_AFTER_MS } from './worker/outbox';
import {
  DOWN_YOU_AFTER,
  executionerOver,
  SPAR_FACTION,
  SPAR_MATE_ID,
  SPAR_TEEN_ID,
  sparButtons,
  sparSpawns,
  type DuelistOptions,
  type SparRole,
  type SparSpawn,
} from './sparring';

/** A fresh loot seed for a new game: 64 bits of entropy as hex (like the server's room seeds). */
export function newLootSeed(): string {
  const words = crypto.getRandomValues(new Uint32Array(2));
  return [...words].map((w) => w.toString(16).padStart(8, '0')).join('');
}

export interface LocalGameOptions {
  seed: string;
  /**
   * This game's loot seed (#37). The single-player world is fixed, so a new one per game keeps
   * each playthrough's loot different. Made fresh when left out; tests pin it.
   */
  lootSeed?: string;
  displayName: string;
  appearance?: Appearance;
  /**
   * The generated world (from `seed`), or a function that generates it when the game starts (the
   * sim worker's way: the page never posts world data to it, #161). Takes precedence over
   * `staticWorld`.
   */
  world?: WorldData | (() => WorldData);
  /** A place to lay into the world generated from `seed` (#315). Plain data. */
  stamp?: WorldStamp;
  /** Collision geometry without a generated world (tests). */
  staticWorld?: StaticWorldData;
  /** Scripted test bots: none in play; the benchmark and `?bots=N` ask for them (#261). */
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
   * Lootable containers (#37), off in every session preset until their art passes review.
   * Test-kit, dev and test builds turn them on (`TEST_KIT`, see `create-transport.ts`).
   */
  containersOn?: boolean;
  /** The downed rules (#42), off in every session preset until their screens pass review. */
  downedRulesOn?: boolean;
  /**
   * Crafting (#307), off in every session preset until its screens and items pass review.
   * Test-kit, dev and test builds turn it on (`TEST_KIT`, see `create-transport.ts`).
   */
  craftingOn?: boolean;
  /**
   * Start the local player just in front of (and facing) the nearest resource node of this
   * kind (#34), or of the camp stash with `stash` (#38). Test and preview builds only
   * (`?spawn=`, see `create-transport.ts`).
   */
  spawnNear?: string;
  /**
   * The sparring ground (`?spar=1`, dev and test builds only; see `sparring.ts`): scripted
   * fighters round the local player and, with `teenAppearance`, a sparring `TEEN` player.
   */
  sparring?: {
    teenAppearance?: Appearance;
    targetHealth?: number;
    targetAhead?: number;
    targetHeight?: number | undefined;
    targetFights?: boolean;
    /** The target swings flat at head height (`spar-content.ts`). */
    flat?: boolean;
    others?: { ahead: number; right: number }[];
    /**
     * An `enemy` ID: they are real ones, not scripted. They come at the player's first press of any
     * button: loading takes as long as it takes, and they would have won by the end of it.
     */
    foe?: string | undefined;
    deathRules?: DeathRulesDef;
    downYou?: boolean;
    /** With `downYou`: a sparring teammate stands at camp, and a down has a team (#397). */
    team?: Appearance;
    /** How the duelist fights, for captures of a hurt player (#337). */
    duelist?: DuelistOptions;
  };
  /**
   * The world waits at tick 0 until the client lets it go (`setPaused(false)`, #353): nothing
   * moves, strikes, burns down or counts behind the loading screen. Single player only.
   */
  startHeld?: boolean;
  /**
   * Start Day 1 at this phase instead of `DAY` (#215: the luminance guard and captures at
   * night). Test and preview builds only (`?phase=`, see `create-transport.ts`).
   */
  startPhase?: Phase;
  /**
   * Start the camp fire with this much fuel, seconds of burning (`?fire=`, test-kit builds only:
   * #397 blind review, captures of the fire low and out). Through the sim's own fire controls;
   * no fire in the game, nothing.
   */
  startFireFuel?: number;
  /**
   * Start from this `start-scenario` (#306: Test starts, test-kit builds only): the sim builds
   * the game from the scenario's described state through its normal rules. An id that names no
   * scenario starts a new game. `startPhase` still overrides the scenario's phase.
   */
  scenario?: string;
  /**
   * Turn creature spawning on for this game (#46: Test starts → Creatures, `?creatures=on`;
   * test-kit builds only). Absent: the session preset decides, and every shipped preset has it off.
   */
  enemySpawns?: boolean;
  /** Spawn clearance and quiet start for this game (#393's playable build). */
  enemySpawnTuning?: SimOptions['enemySpawnTuning'];
  /** Enemies wanted near the player by day (#393's playable build). Absent: the AI default. */
  enemiesPerPlayer?: number;
  /**
   * Turn wild chihuahua encounters on for this game (#64: Test starts → Chihuahuas,
   * `?chihuahuas=on`; test-kit builds only). Absent: the session preset decides (off in all).
   */
  chihuahuaEncounters?: boolean;
  /**
   * A crew in the world (#465: `?crew=on`, test-kit and playable builds only). A start then brings
   * its scenario's crew, named (content's `start-scenario.crew`).
   */
  crewInWorld?: boolean;
  /**
   * Simulate the camp fire for this game (#52: `?campfire=on`; test-kit builds only). Absent: the
   * session preset decides (off in all).
   */
  campfireOn?: boolean;
  /**
   * Keep Mark and send the night's wave for this game (#51: `?nightwaves=on`; test-kit builds
   * only). Absent: the session preset decides (off in all).
   */
  nightWavesOn?: boolean;
  /** Stage scares for this game (#491: `?scares=on`, `SimOptions.scares`). */
  scaresOn?: boolean;
  /** At least this many come to camp every night (`SimOptions.nightWaveAtLeast`). */
  nightWaveAtLeast?: number;
  /** Night by night in place of that (`SimOptions.nightWaveLadder`, #482). */
  nightWaveLadder?: { readonly byNight: readonly number[]; readonly halfNightExtra: number };
  /** The killed replaced (`SimOptions.nightWaveReplace`, #482). */
  nightWaveReplace?: SimOptions['nightWaveReplace'];
}

/** The sim module's entry points the host needs (injected so the host stays testable). */
export interface SimModule {
  initSim(): Promise<void>;
  createSim: typeof CreateSim;
  /** Present to time ticks (#156); hosts given a `reportTimings` callback use it. */
  TickProfiler?: typeof TickProfilerClass;
  /** Present to start from a scenario (#306: `scenario`); with the content the sim runs. */
  startStateForScenario?: typeof StartStateForScenario;
  defaultContent?: typeof DefaultContent;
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
  /** Real enemies of the sparring ground, until the player's first press (`sparring.foe`). */
  private foes: { id: string; at: SparSpawn['position']; yaw: number }[] = [];
  /** The page's last sign of life (#406); null until the first, so tests and benches tick freely. */
  private lastAlive: number | null = null;
  /** Sparring fighters (`?spar=1`) and how each is scripted. */
  private readonly sparring: { eid: number; role: SparRole; yaw: number }[] = [];
  /**
   * `?spar=down` (#42): where the local player started (the executioner comes once they have
   * walked away from it, then null), and whether it has downed them (it then stands down, so
   * they bleed out and wake at camp once).
   */
  /** Where `?spawn=hide`'s enemy will come, until it has; and how long the player has been down. */
  private seeker: HideSpot['enemy'] | null = null;
  private lowFor = 0;
  private downYouFrom: { x: number; z: number } | null = null;
  private executionerDone = false;
  /**
   * `?spar=1`: the executioner hits the sparring teen until it goes down, then stands idle
   * (#397 gate: it went on swinging, and a player walking past the body took its heavy blows,
   * 26 each, until they were down and the stick did nothing).
   */
  private teenDown = false;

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
    this.paused = options.startHeld === true;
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
    let world =
      typeof this.options.world === 'function' ? this.options.world() : this.options.world;
    if (world && this.options.spawnNear === 'low') world = withLowLog(world);
    if (world && this.options.spawnNear === 'hide') world = withHideLog(world);
    const scenario = this.options.scenario;
    const start =
      scenario && simModule.startStateForScenario && simModule.defaultContent
        ? simModule.startStateForScenario(simModule.defaultContent(), scenario, LOCAL_PLAYER_ID, {
            crew: this.options.crewInWorld === true,
          })
        : null;
    const sim = simModule.createSim({
      ...(this.options.sparring?.flat ? { content: sparContent() } : {}),
      ...(this.profiler ? { profiler: this.profiler } : {}),
      ...(start ? { start } : {}),
      ...(this.options.enemySpawns ? { enemySpawns: true } : {}),
      ...(this.options.enemySpawnTuning ? { enemySpawnTuning: this.options.enemySpawnTuning } : {}),
      ...(this.options.enemiesPerPlayer !== undefined
        ? { config: { ai: { population: { perPlayer: this.options.enemiesPerPlayer } } } }
        : {}),
      ...(this.options.chihuahuaEncounters ? { chihuahuaEncounters: true } : {}),
      ...(this.options.crewInWorld ? { crewInWorld: true } : {}),
      ...(this.options.campfireOn ? { campfireOn: true } : {}),
      ...(this.options.nightWavesOn ? { nightWavesOn: true } : {}),
      ...(this.options.scaresOn ? { scares: true } : {}),
      ...(this.options.nightWaveAtLeast === undefined
        ? {}
        : { nightWaveAtLeast: this.options.nightWaveAtLeast }),
      ...(this.options.nightWaveLadder === undefined
        ? {}
        : { nightWaveLadder: this.options.nightWaveLadder }),
      ...(this.options.nightWaveReplace === undefined
        ? {}
        : { nightWaveReplace: this.options.nightWaveReplace }),
      seed: this.options.seed,
      lootSeed: this.options.lootSeed ?? newLootSeed(),
      ...(this.options.containersOn ? { containersOn: true } : {}),
      ...(this.options.downedRulesOn ? { downedRulesOn: true } : {}),
      ...(this.options.craftingOn ? { craftingOn: true } : {}),
      mode: 'SINGLE_PLAYER',
      ...(this.options.sparring?.team ? { downedAlone: false } : {}),
      ...(this.options.sparring?.deathRules
        ? { deathRules: this.options.sparring.deathRules }
        : {}),
      ...(world ? { world } : {}),
      ...(this.options.staticWorld ? { staticWorld: this.options.staticWorld } : {}),
    });
    this.sim = sim;
    // The AI's grid around camp, while still loading, so the first spawns' tick builds none (#377).
    for (const _ of sim.prebuildNav());
    if (this.options.startPhase) sim.setStartPhase(this.options.startPhase);
    const fire = sim.campfire;
    // Seconds of burning, at the rate this fire burns (its fuel is in the light's own units).
    if (fire && this.options.startFireFuel !== undefined)
      fire.setFuel(this.options.startFireFuel * fire.state().burnPerSecond);
    const { displayName, appearance, botAppearances = [] } = this.options;
    const entityId = sim.addPlayer(LOCAL_PLAYER_ID, {
      displayName,
      ...(appearance ? { appearance } : {}),
    });
    if (this.options.spawnNear && world) spawnNear(sim, world, this.options.spawnNear);
    if (world && this.options.spawnNear === 'hide') this.seeker = seekerAt(world);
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
      ...(sim.downedRulesOn ? { downedRules: true } : {}),
    });
    this.stream = new SnapshotStream({ viewer: entityId, interest: NO_INTEREST });
    this.entityId = entityId;
    this.roster.update(sim.snapshot());
    this.send(this.roster.full());
    this.publish();
    const sync = [
      sim.phaseSync(),
      sim.inventorySync(LOCAL_PLAYER_ID),
      sim.stashSync(),
      sim.equipmentSync(LOCAL_PLAYER_ID),
      sim.resourceNodeSync(),
      sim.containerSync(),
      sim.progressionSync(LOCAL_PLAYER_ID),
      sim.recipesSync(LOCAL_PLAYER_ID), // the recipes known, with crafting on (#307)
      ...sim.packSync(), // where the player's packs lie (#42)
      sim.partySync(LOCAL_PLAYER_ID),
      sim.wildChihuahuaSync(),
      sim.enemySync(), // which enemy each is, for its sounds (#49)
      sim.crewSync(), // the crew in the world (#465)
      sim.campfireSync(), // the camp fire, when this game simulates it (#52)
      sim.markSync(LOCAL_PLAYER_ID), // the player's Mark, when this game keeps it (#51)
    ].filter((e) => e !== undefined);
    if (sync.length > 0) this.send({ type: 'EVENTS', events: sync });
    this.last = this.now();
    if (autoTick) this.timer = setInterval(() => this.update(), TICK_MS / 2);
  }

  private spawnSparring(sim: Sim, entityId: number): void {
    const {
      teenAppearance,
      targetHealth,
      targetAhead,
      targetHeight,
      targetFights,
      others,
      foe,
      downYou = false,
      team,
    } = this.options.sparring ?? {};
    const entities = sim.snapshot().entities;
    const local = entities[entityId]?.transform;
    if (!local) return;
    if (downYou) this.downYouFrom = { x: local.x, z: local.z };
    // A teammate who can come (`sparTeam`): stands where they join, at camp, and never moves.
    if (team) sim.addPlayer(SPAR_MATE_ID, { displayName: 'Bea', appearance: team });
    let teen = null;
    if (teenAppearance) {
      const id = sim.addPlayer(SPAR_TEEN_ID, {
        displayName: 'Sparring teen',
        appearance: teenAppearance,
      });
      teen = sim.snapshot().entities[id]?.transform ?? null;
    }
    // `?spar=down` has only the executioner, which comes later: nothing stands in the way.
    if (downYou) return void sim.events.drain();
    for (const spawn of sparSpawns(
      local,
      teen,
      targetHealth,
      targetAhead,
      targetHealth !== undefined,
      targetHeight,
      targetFights,
      others,
      this.options.sparring?.duelist,
    )) {
      if (foe) this.foes.push({ id: foe, at: spawn.position, yaw: spawn.yaw });
      else this.spawnSparFighter(sim, spawn);
    }
    sim.events.drain();
  }

  private spawnSparFighter(sim: Sim, spawn: SparSpawn): void {
    const eid = sim.spawnCombatant({
      faction: SPAR_FACTION,
      position: spawn.position,
      yaw: spawn.yaw,
      healthMax: spawn.healthMax,
      ...(spawn.stats ? { stats: spawn.stats } : {}),
      ...(spawn.hitbox ? { hitbox: spawn.hitbox } : {}),
      ...(this.options.sparring?.flat ? { moveset: SPAR_FLAT } : {}),
    });
    this.sparring.push({ eid, role: spawn.role, yaw: spawn.yaw });
  }

  /** `?spawn=hide`: the enemy comes once the player is down behind the trunk, having seen nobody. */
  private stepSeeker(sim: Sim): void {
    const at = this.seeker;
    if (!at || !(sim.getPlayerMotion(LOCAL_PLAYER_ID)?.mode === 'CROUCH')) return;
    if (++this.lowFor < SEEKER_AFTER) return;
    this.seeker = null;
    sim.spawnEnemy('enemy.practice-hollowed', at, at.yaw);
  }

  /** `?spar=down`: bring the executioner once the player has walked away, stand it down after. */
  private stepDownYou(sim: Sim): void {
    if (this.downYouFrom) {
      const at = sim.getPlayerMotion(LOCAL_PLAYER_ID);
      if (!at) return;
      const away = Math.hypot(at.x - this.downYouFrom.x, at.z - this.downYouFrom.z);
      // Away, and stopped: the executioner then stands right beside them.
      if (away < DOWN_YOU_AFTER || Math.hypot(at.vx, at.vz) > 0.2) return;
      this.downYouFrom = null;
      this.spawnSparFighter(sim, executionerOver(at));
      return;
    }
    if (this.executionerDone) return;
    this.executionerDone = sim.events
      .peek()
      .some((e) => e.type === 'PLAYER_DOWNED' && e.playerId === LOCAL_PLAYER_ID);
    if (!this.executionerDone) return;
    // Its work done, it leaves: the walk back to the pack meets nobody.
    for (let i = this.sparring.length - 1; i >= 0; i--) {
      const f = this.sparring[i]!;
      if (f.role !== 'EXECUTIONER') continue;
      sim.despawnCombatant(f.eid);
      this.sparring.splice(i, 1);
    }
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

  /**
   * The page is alive (#406). Without a sign of life for `STALL_AFTER_MS` (its main thread
   * stalled or frozen) the world stops: the player would otherwise come back to a fight already
   * lost. It goes on from where it stood once the page answers; the silent time is never caught
   * up.
   */
  alive(): void {
    const now = this.now();
    if (this.stalled(now)) this.last = now;
    this.lastAlive = now;
  }

  /** Whether the page has been silent too long for the world to go on. */
  stalled(now = this.now()): boolean {
    return this.lastAlive !== null && now - this.lastAlive > STALL_AFTER_MS;
  }

  /** Advance by the time elapsed since the last update (called by the timer, or by tests). */
  update(): void {
    const sim = this.sim;
    if (!sim || this.paused) return;
    const now = this.now();
    if (this.stalled(now)) {
      this.last = now;
      return;
    }
    const dt = (now - this.last) / 1000;
    this.last = now;
    const ticks = Math.min(this.clock.advance(dt), MAX_TICKS_PER_UPDATE);
    for (let t = 0; t < ticks; t++) {
      // Bots get one scripted input per tick, so they move like real players.
      const tick = sim.tick + 1;
      for (let b = 1; b <= this.bots; b++) sim.applyInput(`bot-${b}`, botInput(b, tick, tick));
      for (const f of this.sparring) {
        const idle = f.role === 'EXECUTIONER' && (this.executionerDone || this.teenDown);
        sim.setCombatantControl(f.eid, {
          buttons: idle ? 0 : sparButtons(f.role, tick),
          yaw: f.yaw,
        });
      }
      sim.tickOnce();
      if (this.seeker) this.stepSeeker(sim);
      if (this.options.sparring?.downYou) this.stepDownYou(sim);
      else if (this.sparring.length > 0 && !this.teenDown)
        this.teenDown = sim.events
          .peek()
          .some((e) => e.type === 'PLAYER_DOWNED' && e.playerId === SPAR_TEEN_ID);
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
      for (const cmd of sanitizeInputBatch(message.commands)) {
        sim.applyInput(LOCAL_PLAYER_ID, cmd);
        if (cmd.buttons === 0) continue;
        for (const f of this.foes.splice(0)) sim.spawnEnemy(f.id, f.at, f.yaw);
      }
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

/** How far to the right of straight ahead a test spawn puts its node (radians). */
const SPAWN_ANGLE = 0.55;
/** How far out on the −Z side a test spawn looks for its node first (m). */
const SPAWN_CAMP_CLEARANCE = 45;
/** …but no further than this from the camp, where the light and the ground are kinder (m). */
const SPAWN_MAX_RANGE = 130;

/** What stands in the way on the ground, as circles: not what is low enough to step on. */
function solidsOf(world: WorldData): { x: number; z: number; r: number }[] {
  const out = world.blockers.map((b) => ({ x: b.x, z: b.z, r: b.radius }));
  for (const { shape, position } of world.solids ?? []) {
    if (shape.type !== 'HULL') continue;
    let [r, top] = [0, 0];
    for (let i = 0; i < shape.points.length; i += 3) {
      r = Math.max(r, Math.hypot(shape.points[i]!, shape.points[i + 2]!));
      top = Math.max(top, shape.points[i + 1]!);
    }
    if (top > 0.3) out.push({ x: position.x, z: position.z, r });
  }
  return out;
}

/**
 * Put the local player in front of a node of `kind` near the camp, facing it (−Z). A `container.`
 * kind stands them before a container of that kind (#37) instead.
 */
function spawnNear(sim: Sim, world: WorldData, kind: string): void {
  if (kind === 'deadfall') return spawnBesideLog(sim, world);
  if (kind === 'stash') return spawnAtStash(sim);
  if (kind === 'clear') return spawnInTheClear(sim, world);
  if (kind === 'wood') return spawnInTheWood(sim, world);
  if (kind === 'low') return spawnBeforeLowLog(sim, world);
  if (kind === 'hide') return spawnToHide(sim, world);
  if (kind === 'campfire') return spawnAtCampfire(sim);
  if (kind === 'aside') return spawnAside(sim);
  if (kind.startsWith('chihuahua.')) return spawnWildAhead(sim, kind);
  if (kind.startsWith('enemy.')) return spawnEnemyAhead(sim, kind);
  const motion = sim.getPlayerMotion(LOCAL_PLAYER_ID);
  if (!motion) return;
  // The world's own heightmap: far from camp the physics ground may not be loaded yet.
  const ground = (x: number, z: number) => sampleHeightmap(world.heightmap, x, z);
  // Trunks, boulders and sites, to keep the player and the camera behind them in the open.
  const solids: { x: number; z: number; r: number }[] = solidsOf(world);
  const container = kind.startsWith('container.');
  const poi = kind.startsWith('poi.');
  // A container stands inside its point of interest, so the site's own circle is no obstacle;
  // nor is the site itself when it is what the player is stood by (#442: `?spawn=poi.<kind>`).
  for (const site of container ? world.landmarks : [...world.pois, ...world.landmarks]) {
    if (poi && 'poi' in site && site.poi === kind) continue;
    solids.push({ x: site.x, z: site.z, r: site.radius });
  }
  // Fallen logs along their length: the camera's collider pulls it in front of one.
  for (const log of world.logs) {
    const steps = Math.max(1, Math.ceil(log.length / (2 * log.radius + 0.5)));
    for (let i = 0; i <= steps; i++) {
      const f = i / steps - 0.5;
      solids.push({
        x: log.x + Math.cos(log.yaw) * log.length * f,
        z: log.z + Math.sin(log.yaw) * log.length * f,
        r: log.radius + 0.2,
      });
    }
  }
  for (let i = 0; i < world.trees.x.length; i++) {
    solids.push({ x: world.trees.x[i]!, z: world.trees.z[i]!, r: world.trees.radius[i]! });
  }
  // Shrubs and ferns big enough to swallow the camera.
  for (let i = 0; i < world.cover.x.length; i++) {
    const size = world.cover.size[i]!;
    if (size > 1) solids.push({ x: world.cover.x[i]!, z: world.cover.z[i]!, r: size / 2 });
  }
  const targets: { x: number; y: number; z: number; size: number }[] = container
    ? containerSites(world.pois, gameContent())
        .filter((c) => c.container === kind)
        .map((c) => ({ x: c.x, y: c.y, z: c.z, size: 0.7 }))
    : poi
      ? world.pois
          .filter((p) => p.poi === kind)
          .map((p) => ({ x: p.x, y: p.y, z: p.z, size: p.radius * 2 }))
      : world.resourceNodes.filter((n) => n.node === kind);
  // Only what can be walked to, where the world ends sooner than its ground (#315).
  const b = world.bounds;
  const near = b
    ? targets.filter((t) => Math.hypot((t.x - b.x) / b.rx, (t.z - b.z) / b.rz) < 1)
    : targets;
  const nodes = near.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  // The player looks down −Z at yaw 0, as the camera starts. Stand on the node's +Z side, a little
  // to its left, so the node is ahead and to the right (inside the facing cone) and the camera
  // over the shoulder sees it beside the player rather than behind them.
  const place = (n: (typeof nodes)[number]) => {
    const d = n.size / 2 + 1.1;
    return { x: n.x - d * Math.sin(SPAWN_ANGLE), z: n.z + d * Math.cos(SPAWN_ANGLE) };
  };
  // Prefer a node well out on the −Z side (the camp behind the camera) with open, level ground
  // where the player and the camera stand; any node of the kind, failing that.
  const open = (n: (typeof nodes)[number]) => {
    // No trunk or boulder right beside the node, to hide it or throw it into shadow.
    if (solids.some((s) => Math.hypot(s.x - n.x, s.z - n.z) < s.r + n.size / 2 + 1.5)) {
      return false;
    }
    const p = place(n);
    for (const back of [0, 1.5, 3, 4.5, 6]) {
      const [x, z] = [p.x + 0.6, p.z + back];
      // Level, and not down in a stream bed or bog (they are carved below the forest floor).
      const h = ground(x, z);
      if (Math.abs(h - n.y) > 0.6 || h < -0.15) return false;
      if (solids.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 0.9)) return false;
    }
    return true;
  };
  const best =
    nodes.find(
      (n) => n.z < -SPAWN_CAMP_CLEARANCE && Math.hypot(n.x, n.z) < SPAWN_MAX_RANGE && open(n),
    ) ??
    nodes.find(open) ??
    nodes[0];
  if (!best) return;
  const { x, z } = place(best);
  const y = ground(x, z) + 0.05;
  sim.setPlayerMotion(LOCAL_PLAYER_ID, { ...motion, x, y, z, yaw: 0, vx: 0, vy: 0, vz: 0 });
}

/**
 * `?spawn=deadfall` (#247, review captures): stand on the open ground just +Z of the nearest
 * sloped deadfall log out from the camp that lies roughly east–west, so the log is straight
 * ahead of the camera, which starts looking down −Z (yaw 0).
 */
function spawnBesideLog(sim: Sim, world: WorldData): void {
  const motion = sim.getPlayerMotion(LOCAL_PLAYER_ID);
  if (!motion) return;
  const ground = (x: number, z: number) => sampleHeightmap(world.heightmap, x, z);
  const solids: { x: number; z: number; r: number }[] = solidsOf(world);
  for (let i = 0; i < world.trees.x.length; i++) {
    solids.push({ x: world.trees.x[i]!, z: world.trees.z[i]!, r: world.trees.radius[i]! });
  }
  const clear = (x: number, z: number, gap: number) =>
    !solids.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + gap) &&
    !world.logs.some((l) => Math.hypot(l.x - x, l.z - z) < l.length / 2 + 0.8);
  const logs = world.logs
    .filter(
      (l) =>
        Math.abs(l.pitch) > 0.08 &&
        Math.abs(Math.cos(l.yaw)) > 0.85 &&
        Math.hypot(l.x, l.z) > SPAWN_CAMP_CLEARANCE,
    )
    .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  for (const log of logs) {
    const x = log.x;
    const z = log.z + log.radius + 2.2;
    const h = ground(x, z);
    if (h < -0.15 || Math.abs(h - log.y) > 1.2) continue;
    // Room for the player and, behind them, the camera (clear of low crowns too).
    if (![0, 2, 4, 6].every((back) => clear(x, z + back, 2.5))) continue;
    sim.setPlayerMotion(LOCAL_PLAYER_ID, {
      ...motion,
      x,
      y: h + 0.05,
      z,
      yaw: 0,
      vx: 0,
      vy: 0,
      vz: 0,
    });
    return;
  }
}

/** Ticks the player has been down before `?spawn=hide`'s enemy comes. */
const SEEKER_AFTER = 8;

function seekerAt(world: WorldData): HideSpot['enemy'] | null {
  return hideSpot({ ...world, logs: world.logs.slice(0, -1) })?.enemy ?? null;
}

/** `?spawn=hide` (#333): behind the trunk that `withHideLog` laid in the open. */
function spawnToHide(sim: Sim, world: WorldData): void {
  const motion = sim.getPlayerMotion(LOCAL_PLAYER_ID);
  const spot = hideSpot({ ...world, logs: world.logs.slice(0, -1) });
  if (!motion || !spot) return;
  sim.setPlayerMotion(LOCAL_PLAYER_ID, { ...motion, ...spot.start, vx: 0, vy: 0, vz: 0 });
}

/** The fight's own room (m), and how far round it the trunks count. */
const WOOD_ROOM = 2;
const WOOD_ROUND = 7;
/** The dead keep away from a burning fire (m). */
const WOOD_FROM_FIRE = 14;

/**
 * `?spawn=wood` (#484, recordings of a fight among trees): room for the fight itself, and as many trunks
 * as there are round it, where the camera stands and the enemies come from.
 */
function spawnInTheWood(sim: Sim, world: WorldData): void {
  const motion = sim.getPlayerMotion(LOCAL_PLAYER_ID);
  if (!motion) return;
  // (A stamped place has its trunks among its posts.)
  const isTrunk = (b: { radius: number; height: number }) => b.radius < 0.7 && b.height > 4;
  const trunks = world.blockers.filter(isTrunk).map((b) => ({ x: b.x, z: b.z }));
  for (let i = 0; i < world.trees.x.length; i++)
    trunks.push({ x: world.trees.x[i]!, z: world.trees.z[i]! });
  const others = [
    ...world.blockers.filter((b) => !isTrunk(b)).map((b) => ({ x: b.x, z: b.z, r: b.radius })),
    ...world.logs.map((l) => ({ x: l.x, z: l.z, r: l.length / 2 })),
    ...[...world.pois, ...world.landmarks].map((s) => ({ x: s.x, z: s.z, r: s.radius })),
    { ...sim.craftingStation, r: WOOD_FROM_FIRE },
  ];
  const b = world.bounds ?? { x: 0, z: 0, rx: 80, rz: 80 };
  let best = { x: motion.x, z: motion.z, score: 0 };
  for (let x = Math.ceil(b.x - b.rx); x <= b.x + b.rx; x++)
    for (let z = Math.ceil(b.z - b.rz); z <= b.z + b.rz; z++) {
      if (Math.hypot((x - b.x) / b.rx, (z - b.z) / b.rz) > 0.75) continue;
      if (others.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + WOOD_ROOM)) continue;
      let score = 0;
      for (const t of trunks) {
        const off = Math.hypot(t.x - x, t.z - z);
        if (off < WOOD_ROOM) score = -Infinity;
        else if (off < WOOD_ROUND) score += 1 / off;
      }
      if (score > best.score) best = { x, z, score };
    }
  const { x, z } = best;
  const y = sampleHeightmap(world.heightmap, x, z) + 0.05;
  sim.setPlayerMotion(LOCAL_PLAYER_ID, { ...motion, x, y, z, yaw: 0, vx: 0, vy: 0, vz: 0 });
}

/** `?spawn=low` (#333): before the trunk that `withLowLog` leaned against a tree, facing it. */
function spawnBeforeLowLog(sim: Sim, world: WorldData): void {
  const motion = sim.getPlayerMotion(LOCAL_PLAYER_ID);
  // It is in the world already: find the same spot in the world without it.
  const spot = lowSpot({ ...world, logs: world.logs.slice(0, -1) });
  if (motion && spot)
    sim.setPlayerMotion(LOCAL_PLAYER_ID, { ...motion, ...spot.start, vx: 0, vy: 0, vz: 0 });
}

/** A recording's ground is looked for this far out (m), and wants this much of it lit and free. */
const CLEAR_RANGE = 150;
const CLEAR_RADIUS = 10;

/** Square metres of ground within `range` that a tree's crown or trunk throws its shadow on. */
function treeShade(world: WorldData, range: number): (x: number, z: number) => boolean {
  const n = 2 * range + 1;
  const shaded = new Uint8Array(n * n);
  const [lx, ly, lz] = MOON_TOWARDS;
  const { x: tx, z: tz, height } = world.trees;
  for (let i = 0; i < tx.length; i++)
    for (let up = 0.15; up <= 1; up += 0.05) {
      const y = height[i]! * up;
      const x = tx[i]! - (lx / ly) * y;
      const z = tz[i]! - (lz / ly) * y;
      const r = up < 0.3 ? 0.6 : 2.6;
      for (let a = Math.max(-range, Math.floor(x - r)); a <= Math.min(range, x + r); a++)
        for (let b = Math.max(-range, Math.floor(z - r)); b <= Math.min(range, z + r); b++)
          shaded[(a + range) * n + b + range] = 1;
    }
  return (x, z) => shaded[(Math.round(x) + range) * n + Math.round(z) + range] === 1;
}

/**
 * `?spawn=clear` (#310, recordings of a fight): level ground outside the camp, out of the trees'
 * shadows and away from any trunk, boulder, log or site.
 */
function spawnInTheClear(sim: Sim, world: WorldData): void {
  const motion = sim.getPlayerMotion(LOCAL_PLAYER_ID);
  if (!motion) return;
  const solids: { x: number; z: number; r: number }[] = [
    ...world.blockers.map((b) => ({ x: b.x, z: b.z, r: b.radius })),
    ...world.logs.map((l) => ({ x: l.x, z: l.z, r: l.length / 2 })),
    ...[...world.pois, ...world.landmarks].map((s) => ({ x: s.x, z: s.z, r: s.radius })),
  ];
  for (let i = 0; i < world.trees.x.length; i++)
    solids.push({ x: world.trees.x[i]!, z: world.trees.z[i]!, r: world.trees.radius[i]! });
  const ground = (x: number, z: number) => sampleHeightmap(world.heightmap, x, z);
  const shaded = treeShade(world, CLEAR_RANGE + CLEAR_RADIUS);
  /** 0..1: how much of the ground around is lit. */
  const lit = (x: number, z: number) => {
    let all = 0;
    let light = 0;
    for (let a = -CLEAR_RADIUS; a <= CLEAR_RADIUS; a += 2)
      for (let b = -CLEAR_RADIUS; b <= CLEAR_RADIUS; b += 2) {
        if (Math.hypot(a, b) >= CLEAR_RADIUS) continue;
        all++;
        if (!shaded(x + a, z + b)) light++;
      }
    return light / all;
  };
  let best = { x: motion.x, z: motion.z, score: 0 };
  for (let x = -CLEAR_RANGE; x <= CLEAR_RANGE; x += 2)
    for (let z = -CLEAR_RANGE; z <= CLEAR_RANGE; z += 2) {
      if (Math.hypot(x, z) < SPAWN_CAMP_CLEARANCE) continue;
      const h = ground(x, z);
      const level = [0, 1, 2, 3].every((k) => {
        const a = (k * Math.PI) / 2;
        return Math.abs(ground(x + Math.sin(a) * 4, z + Math.cos(a) * 4) - h) < 0.35;
      });
      if (h < -0.15 || !level) continue;
      const light = lit(x, z);
      if (light <= best.score - 1) continue;
      let room = CLEAR_RADIUS;
      for (const s of solids) room = Math.min(room, Math.hypot(s.x - x, s.z - z) - s.r);
      const score = light + room / CLEAR_RADIUS;
      if (score > best.score) best = { x, z, score };
    }
  const { x, z } = best;
  const y = ground(x, z) + 0.05;
  sim.setPlayerMotion(LOCAL_PLAYER_ID, { ...motion, x, y, z, yaw: 0, vx: 0, vy: 0, vz: 0 });
}

/** How far from the campfire's edge a test spawn stands (m), in its reach (#307). */
const CAMPFIRE_SPAWN_GAP = 0.6;

/**
 * `?spawn=campfire`: the local player just south of the campfire, looking at it (−Z), so a
 * campfire recipe can be made at once (#307: e2e and review captures).
 */
function spawnAtCampfire(sim: Sim): void {
  const motion = sim.getPlayerMotion(LOCAL_PLAYER_ID);
  if (!motion) return;
  const { x, z, radius } = sim.craftingStation;
  sim.setPlayerMotion(LOCAL_PLAYER_ID, {
    ...motion,
    x,
    z: z + radius + CAMPFIRE_SPAWN_GAP,
    yaw: 0,
    vx: 0,
    vy: 0,
    vz: 0,
  });
}

/** Where `?spawn=aside` stands, from the camp fire (m): past its light and what it offers. */
const ASIDE = { x: 2.4, z: 13.8 } as const;

/**
 * `?spawn=aside`: south of the camp, looking at it (−Z). A Hollowed fights there: nearer to a burning
 * fire it walks off, and by one that is out the fire's own tag stands in the picture (#310).
 */
function spawnAside(sim: Sim): void {
  const motion = sim.getPlayerMotion(LOCAL_PLAYER_ID);
  if (!motion) return;
  const { x, z } = sim.craftingStation;
  const at = { x: x + ASIDE.x, z: z + ASIDE.z, yaw: 0, vx: 0, vy: 0, vz: 0 };
  sim.setPlayerMotion(LOCAL_PLAYER_ID, { ...motion, ...at });
}

/** How far from the camp stash's centre a test spawn stands (m): its edge in reach (1.6 m). */
const STASH_SPAWN_DISTANCE = 1.8;
/**
 * How far to the right of straight ahead the stash is (radians), inside the facing cone: wider
 * than for nodes, so a phone held sideways shows the crate beside the prompt, not under it.
 */
const STASH_SPAWN_ANGLE = 0.8;

/**
 * Where `?spawn=chihuahua.<type>` places a wild chihuahua (#64): this far from the player,
 * metres, and this far round to the right of straight ahead, radians, so the player's own body
 * does not hide it from the follow camera. Within reach, so a test can make an offer at once.
 */
const WILD_AHEAD_DISTANCE = 1.5;
const WILD_AHEAD_ANGLE = 0.55;

/**
 * `?spawn=chihuahua.<type>`: a wild chihuahua a few steps ahead of the local player, facing them,
 * so the default camera frames both (#64: review captures). An unknown type places nothing.
 */
function spawnWildAhead(sim: Sim, chihuahuaId: string): void {
  const motion = sim.getPlayerMotion(LOCAL_PLAYER_ID);
  if (!motion) return;
  // Yaw 0 faces -Z; turning right is a smaller yaw.
  const yaw = motion.yaw - WILD_AHEAD_ANGLE;
  const x = motion.x - Math.sin(yaw) * WILD_AHEAD_DISTANCE;
  const z = motion.z - Math.cos(yaw) * WILD_AHEAD_DISTANCE;
  try {
    sim.spawnWildChihuahua(chihuahuaId, { x, z }, yaw + Math.PI);
  } catch {
    // Not a chihuahua type: nothing to place.
  }
}

/**
 * Put an enemy of `enemyId` straight ahead of the player, as far as `spawnWildAhead` puts a
 * chihuahua, facing them (#353): a blow thrown without turning reaches it.
 */
function spawnEnemyAhead(sim: Sim, enemyId: string): void {
  const motion = sim.getPlayerMotion(LOCAL_PLAYER_ID);
  if (!motion) return;
  const yaw = motion.yaw;
  const x = motion.x - Math.sin(yaw) * WILD_AHEAD_DISTANCE;
  const z = motion.z - Math.cos(yaw) * WILD_AHEAD_DISTANCE;
  try {
    sim.spawnEnemy(enemyId, { x, z }, yaw + Math.PI);
  } catch {
    // Not an enemy type: nothing to place.
  }
}

/**
 * Put the local player on the camp stash's far side from the fire, looking down −Z with the
 * crate ahead and to the right (as `spawnNear` does for nodes, a little wider), so it is in reach, in the facing
 * cone and in view beside the player rather than behind them, with the fire beyond (#38).
 */
function spawnAtStash(sim: Sim): void {
  const motion = sim.getPlayerMotion(LOCAL_PLAYER_ID);
  if (!motion) return;
  const { x, y, z } = sim.stash.position;
  sim.setPlayerMotion(LOCAL_PLAYER_ID, {
    ...motion,
    x: x - STASH_SPAWN_DISTANCE * Math.sin(STASH_SPAWN_ANGLE),
    y: y + 0.05,
    z: z + STASH_SPAWN_DISTANCE * Math.cos(STASH_SPAWN_ANGLE),
    yaw: 0,
    vx: 0,
    vy: 0,
    vz: 0,
  });
}
