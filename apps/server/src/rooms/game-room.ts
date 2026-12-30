import { Room, matchMaker, type Client } from '@colyseus/core';
import {
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  RECONNECT_WINDOW_MS,
  RosterTracker,
  SERVER_TICK_HZ,
  SnapshotStream,
  TICK_MS,
  encodeMotion,
  eventsFor,
  normalizeDisplayName,
  sanitizeAppearance,
  sanitizeInputBatch,
  type EventsMessage,
  type Intent,
  type IntentResultMessage,
  type JoinGameOptions,
  type LobbyMessage,
  type RosterMessage,
  type WelcomeMessage,
  type WireFrame,
  type WorldSnapshot,
  playerMotion,
  wireFrame,
} from '@fch/protocol';
import {
  Infiltrator,
  Lobby,
  buildStaticPhysics,
  createComms,
  createSim,
  defaultContent,
  infiltratorArc,
  infiltratorPersona,
  initSim,
  motionBookkeeping,
  type Sim,
} from '@fch/sim';
import { randomBytes } from 'node:crypto';
import { GameCodeAllocator } from '../game-codes';
import { GameError } from '../game-errors';
import { sameWorldVersion, type WorldData } from '@fch/worldgen';
import { serverWorldVersion } from '../world';
import { roomWorldOffThread } from '../worldgen/pool';
import { runInSlices } from '../worldgen/slices';
import { RoomTickMetrics, type RoomTickReport } from './tick-metrics';
import { routeCommsIntent } from './comms-routing';
import { loadConfig } from '../config';
import type { HollowVoice } from '../hollowman/hollow-voice';
import { voiceFactory, type VoiceFactory } from '../hollowman/voice-factory';

/**
 * The shared camp's tier for the Hollowman's arc triggers (#230). Camp tiers are not simulated
 * yet, so every camp is tier 1 and only the night triggers apply (ADR 0052).
 */
const CAMP_TIER = 1;

/**
 * Shared across rooms in this process. Codes of live rooms here stay reserved in the allocator;
 * `isTaken` also asks the matchmaker, which covers rooms on other processes.
 */
export const gameCodes = new GameCodeAllocator(
  async (code) => (await matchMaker.query({ roomId: code })).length > 0,
);

export const MAX_CLIENT_MESSAGES_PER_SECOND = 60;
/**
 * The least time between two `MOTION`s to one client (ADR 0027): a second, the client's own
 * RESYNC retry interval. Join and reconnect send one at once whatever the interval.
 */
export const MOTION_MIN_INTERVAL_TICKS = SERVER_TICK_HZ;

/** A fresh room seed: 64 bits of entropy as hex. Every system's RNG forks from it. */
export function newRoomSeed(): string {
  return randomBytes(8).toString('hex');
}

/**
 * Reject anything that is not a compatible host/join request: another wire protocol, or another
 * worldgen version or world content (#149), with which the client would rebuild a different world
 * from the seed than the one this server simulates.
 */
export function validateJoinOptions(options: unknown): JoinGameOptions {
  const o = (options ?? {}) as Partial<JoinGameOptions>;
  if (o.protocolVersion !== PROTOCOL_VERSION) throw new GameError('VERSION_MISMATCH');
  const world = serverWorldVersion();
  if (!sameWorldVersion(world, o)) throw new GameError('VERSION_MISMATCH');
  return {
    protocolVersion: o.protocolVersion,
    ...world,
    displayName: normalizeDisplayName(o.displayName),
    appearance: sanitizeAppearance(o.appearance),
  };
}

/** Listing metadata the join endpoint reads before reserving a seat. */
export interface GameRoomMetadata {
  acceptingPlayers: boolean;
}

/** An intent payload with at least a string `type`; the sim validates the rest. */
function asIntent(value: unknown): Intent | null {
  const type = (value as { type?: unknown } | null)?.type;
  return typeof type === 'string' ? (value as Intent) : null;
}

/**
 * One multiplayer game. The room id *is* the game code, so a code resolves to its room with a
 * plain id lookup. The room is a thin adapter: it owns a lobby and a sim, steps the sim at the
 * server tick rate once the game has started, and maps clients to players. Rules live in
 * `@fch/sim`.
 */
/** How long a room took to create (logged once per room). */
export interface RoomCreatedReport {
  code: string;
  /**
   * Generating the room's world from its seed, wall time. It runs on a worldgen worker (#149), so
   * this thread, and every other room on it, keeps ticking meanwhile.
   */
  worldgenMs: number;
  /**
   * All of `onCreate`, wall time: code, sim and physics init, worldgen, static colliders (built in
   * slices), sim creation. Most of it is spent waiting, not blocking this thread (#149).
   */
  createMs: number;
}

export class GameRoom extends Room {
  /**
   * How long a dropped player's seat and entity are kept. A static so tests can shorten it;
   * the game always uses `RECONNECT_WINDOW_MS`.
   */
  static reconnectWindowMs = RECONNECT_WINDOW_MS;
  /**
   * Builds a room's world from its seed. A static so tests that only need a valid world can use
   * a cheaper one (#186); the game always uses `roomWorldOffThread`: `roomWorld` (which clients
   * rebuild from WELCOME) on a worldgen worker, so creating a room never stalls the others (#149).
   */
  static worldFor: (seed: string) => WorldData | Promise<WorldData> = roomWorldOffThread;
  /** Where each room's periodic tick-time summary goes (#156). The server sets it to its logger. */
  static tickReporter: ((report: RoomTickReport) => void) | null = null;
  /** Where each room's creation time goes (#169): the whole of `onCreate`, and worldgen in it. */
  static createdReporter: ((report: RoomCreatedReport) => void) | null = null;
  /** The wall clock chat and ping limits run on (#87). A static so tests can drive it. */
  static commsClock: () => number = () => performance.now();
  /**
   * Writes the Hollowman's chat lines (#230), one voice per room. The server sets it from its
   * config; until then (tests), fallback lines only, never a network call.
   */
  static voiceFor: VoiceFactory = voiceFactory(loadConfig({}).hollowman);
  /** The `infiltrator-arc` rooms run (null: the content's default). */
  static infiltratorArcId: string | null = null;
  /** Lootable containers on in this server's games (`LOOT_CONTAINERS=on`, #37); else the preset's. */
  static lootContainers = false;
  /** The downed rules on in this server's games (`DOWNED_RULES=on`, #42); else the preset's. */
  static downedRules = false;
  /** The developer console's commands run in this server's games (`DEV_MODE=on`, #30). */
  static devMode = false;
  override maxClients = MAX_PLAYERS;
  /** Inputs arrive at 20 Hz; anything far above that is abuse and disconnects the client. */
  override maxMessagesPerSecond = MAX_CLIENT_MESSAGES_PER_SECOND;
  private sim: Sim | null = null;
  private readonly lobby = new Lobby();
  /** Text chat and pings (#87): rules in `@fch/sim`, in the lobby and in game. */
  private readonly comms = createComms();
  /** Lobby version last broadcast, and the metadata last published. */
  private lobbySent = -1;
  private acceptingSent: boolean | null = null;
  /**
   * Each client's snapshot stream (ADR 0027): deltas against what that client acknowledged.
   * Created on join and reconnect (so the first message is a keyframe), dropped on disconnect.
   */
  private readonly streams = new Map<string, SnapshotStream>();
  /** Clients that get their player's exact motion with their next snapshot (`MOTION`). */
  private readonly resync = new Set<string>();
  /** The tick of each client's last `MOTION`, for `MOTION_MIN_INTERVAL_TICKS`. */
  private readonly motionSent = new Map<string, number>();
  /** Player identity and looks, sent on change instead of in every snapshot (ADR 0027). */
  private readonly roster = new RosterTracker();
  private readonly tickMetrics = new RoomTickMetrics();
  /** The Hollowman in chat (#230): rules in `@fch/sim`, words from the room's voice. */
  private infiltrator: Infiltrator | null = null;
  private voice: HollowVoice | null = null;
  private disposed = false;

  /** Runs before a seat is reserved (on host and on join). */
  static override async onAuth(_token: string, options: unknown): Promise<true> {
    validateJoinOptions(options);
    return true;
  }

  override async onCreate(): Promise<void> {
    const createStarted = performance.now();
    // The code stays reserved in this process until the room is disposed.
    const code = await gameCodes.allocate();
    try {
      this.roomId = code;
      // Private rooms are reachable only by id (code), never by `join`/`joinOrCreate` matchmaking.
      await this.setPrivate(true);
      await initSim();
      // The world comes from the seed; clients rebuild the same one from the seed in WELCOME.
      const seed = newRoomSeed();
      const worldgenStarted = performance.now();
      const world = await GameRoom.worldFor(seed);
      const worldgenMs = performance.now() - worldgenStarted;
      // The colliders a slice at a time, so the rooms already on this thread keep ticking.
      const staticPhysics = await runInSlices(buildStaticPhysics(world));
      this.sim = createSim({
        seed,
        // Each game's own loot (#37); the room keeps it as `sim.lootSeed`.
        lootSeed: newRoomSeed(),
        ...(GameRoom.lootContainers ? { containersOn: true } : {}),
        ...(GameRoom.downedRules ? { downedRulesOn: true } : {}),
        ...(GameRoom.devMode ? { devMode: true } : {}),
        mode: 'MULTIPLAYER',
        world,
        staticPhysics,
        profiler: this.tickMetrics.profiler,
      });
      // The AI's grid around camp, a slice at a time too, so the first spawns build none (#377).
      await runInSlices(this.sim.prebuildNav());
      const content = defaultContent();
      const arc = infiltratorArc(content, GameRoom.infiltratorArcId ?? undefined);
      const persona = infiltratorPersona(content, arc);
      this.infiltrator = new Infiltrator(arc, persona, seed);
      this.voice = GameRoom.voiceFor(persona);
      this.publishLobby();
      this.setSimulationInterval((deltaMs) => this.update(deltaMs), TICK_MS);
      this.onMessage('INPUT', (client, message: unknown) => this.receiveInput(client, message));
      this.onMessage('INTENT', (client, message: unknown) => this.receiveIntent(client, message));
      this.onMessage('ACK', (client, message: unknown) =>
        this.streams.get(client.sessionId)?.ack((message as { tick?: unknown } | null)?.tick),
      );
      // At most one MOTION per client per second (MOTION_MIN_INTERVAL_TICKS), however often
      // it asks: the client retries an unanswered RESYNC after a second too.
      this.onMessage('RESYNC', (client) => {
        if (this.streams.has(client.sessionId)) this.resync.add(client.sessionId);
      });
      GameRoom.createdReporter?.({
        code,
        worldgenMs: Math.round(worldgenMs),
        createMs: Math.round(performance.now() - createStarted),
      });
    } catch (error) {
      gameCodes.release(code);
      throw error;
    }
  }

  override onJoin(client: Client, options: unknown): void {
    const sim = this.requireSim();
    const { displayName, appearance } = validateJoinOptions(options);
    // The join endpoint checks this too; this covers a race and direct Colyseus joins.
    if (!this.lobby.acceptingPlayers) throw new GameError('LATE_JOIN_CLOSED');
    this.lobby.join(client.sessionId, displayName);
    sim.addPlayer(client.sessionId, { displayName, appearance });
    this.welcome(client);
    this.publishLobby();
  }

  /**
   * The connection dropped without the player leaving (network loss, closed tab, reload).
   * Their seat and entity are kept for the reconnect window; the entity stands idle meanwhile.
   * When the window runs out, Colyseus calls `onLeave` and the player is removed.
   */
  override onDrop(client: Client): void {
    this.streams.delete(client.sessionId);
    this.resync.delete(client.sessionId);
    this.motionSent.delete(client.sessionId);
    this.sim?.setPlayerConnected(client.sessionId, false);
    this.lobby.setConnected(client.sessionId, false);
    this.publishLobby();
    void this.allowReconnection(client, GameRoom.reconnectWindowMs / 1000).catch(() => undefined);
  }

  /** Same session id, so the same sim player and entity, with every component intact. */
  override onReconnect(client: Client): void {
    this.requireSim().setPlayerConnected(client.sessionId, true);
    this.lobby.setConnected(client.sessionId, true);
    this.welcome(client);
    this.publishLobby();
  }

  /** Left on purpose, or the reconnect window ran out. */
  override onLeave(client: Client): void {
    this.streams.delete(client.sessionId);
    this.resync.delete(client.sessionId);
    this.motionSent.delete(client.sessionId);
    this.sim?.removePlayer(client.sessionId);
    this.lobby.leave(client.sessionId);
    this.publishLobby();
    this.broadcastEvents(this.comms.removePlayer(client.sessionId, this.commsTime()));
  }

  /**
   * WELCOME, the whole roster, then a keyframe right away so the client can render before the
   * next tick. Everyone else gets the roster change (a new or returning player) first.
   */
  private welcome(client: Client): void {
    const sim = this.requireSim();
    const entityId = sim.playerEntity(client.sessionId);
    if (entityId === undefined) throw new GameError('INTERNAL');
    const stream = new SnapshotStream({ viewer: entityId });
    this.streams.set(client.sessionId, stream);
    this.resync.add(client.sessionId); // prediction starts from the exact state, right away
    this.motionSent.delete(client.sessionId);
    const welcome: WelcomeMessage = {
      type: 'WELCOME',
      protocolVersion: PROTOCOL_VERSION,
      playerId: client.sessionId,
      entityId,
      mode: sim.mode,
      code: this.roomId,
      seed: String(sim.seed),
      tick: sim.tick,
      ...serverWorldVersion(),
      ...(sim.downedRulesOn ? { downedRules: true } : {}),
    };
    client.send(welcome.type, welcome);
    const snapshot = sim.snapshot();
    this.publishRoster(snapshot);
    const roster: RosterMessage = this.roster.full();
    client.send(roster.type, roster);
    this.sendSnapshot(client, wireFrame(snapshot), snapshot);
    // A fresh client (join, reconnect, reload) needs its private inventory, equipment and XP once,
    // which resource nodes are spent (#34) and containers searched (#37), and the shared camp
    // stash (#38), and their party of chihuahuas (#64).
    const sync = [
      sim.phaseSync(),
      sim.inventorySync(client.sessionId),
      sim.stashSync(),
      sim.equipmentSync(client.sessionId),
      sim.resourceNodeSync(),
      sim.containerSync(),
      this.comms.sync(this.commsTime()),
      sim.progressionSync(client.sessionId),
      ...sim.packSync(), // where everyone's packs lie (#42)
      sim.recipesSync(client.sessionId),
      sim.partySync(client.sessionId),
      sim.wildChihuahuaSync(),
      sim.enemySync(), // which enemy each is, for its sounds (#49)
      sim.campfireSync(), // the camp fire, when this game simulates it (#52)
      sim.markSync(client.sessionId), // their Mark, when this game keeps it (#51)
    ].filter((e) => e !== undefined);
    if (sync.length > 0) {
      client.send('EVENTS', { type: 'EVENTS', events: sync } satisfies EventsMessage);
    }
    const lobby: LobbyMessage = { type: 'LOBBY', lobby: this.lobby.state() };
    client.send(lobby.type, lobby);
  }

  /** Send everyone what changed in the roster since the last call, before the snapshot. */
  private publishRoster(snapshot: WorldSnapshot): void {
    const diff = this.roster.update(snapshot);
    if (diff) this.broadcast(diff.type, diff);
  }

  /** Broadcast the lobby if it changed, and keep the listing's join metadata current. */
  private publishLobby(): void {
    if (this.lobby.version !== this.lobbySent) {
      this.lobbySent = this.lobby.version;
      const message: LobbyMessage = { type: 'LOBBY', lobby: this.lobby.state() };
      this.broadcast(message.type, message);
    }
    const acceptingPlayers = this.lobby.acceptingPlayers;
    if (acceptingPlayers !== this.acceptingSent) {
      this.acceptingSent = acceptingPlayers;
      const metadata: GameRoomMetadata = { acceptingPlayers };
      void this.setMetadata(metadata);
    }
  }

  /** Once the game has started, advance the sim; after any tick ran, publish state and events. */
  private update(deltaMs: number): void {
    const sim = this.sim;
    if (!sim || this.lobby.phase !== 'IN_GAME') return;
    if (sim.step(deltaMs / 1000) === 0) return;
    // Late join closes by the day/night position (after Night 2 by default).
    this.lobby.setProgress({ day: sim.phaseClock.day, phase: sim.phase });
    this.publishLobby();
    this.hollowmanTurn(sim);
    const report = this.tickMetrics.collect(this.roomId, this.clients.length);
    if (report) GameRoom.tickReporter?.(report);
    const snapshot = sim.snapshot();
    this.publishRoster(snapshot);
    // Quantized once; each client's stream then encodes its own delta.
    const frame = wireFrame(snapshot);
    for (const client of this.clients) this.sendSnapshot(client, frame, snapshot);
    const events = sim.events.drain();
    if (events.length === 0) return;
    if (events.every((e) => e.audience === undefined)) {
      this.broadcast('EVENTS', { type: 'EVENTS', events } satisfies EventsMessage);
      return;
    }
    // Some events are private (an inventory): each client gets only the ones it may see.
    for (const client of this.clients) {
      const mine = eventsFor(events, client.sessionId);
      if (mine.length > 0)
        client.send('EVENTS', { type: 'EVENTS', events: mine } satisfies EventsMessage);
    }
  }

  private sendSnapshot(client: Client, frame: WireFrame, snapshot: WorldSnapshot): void {
    const stream = this.streams.get(client.sessionId);
    if (!stream || !this.sim) return;
    const bytes = stream.encode(frame, this.sim.lastProcessedInput(client.sessionId));
    if (!bytes) return;
    const last = this.motionSent.get(client.sessionId);
    const due = last === undefined || frame.tick - last >= MOTION_MIN_INTERVAL_TICKS;
    // A request inside the interval waits (it stays in `resync`) instead of being dropped.
    if (due && this.resync.delete(client.sessionId)) {
      this.motionSent.set(client.sessionId, frame.tick);
      const id = this.sim.playerEntity(client.sessionId);
      const motion = playerMotion(id === undefined ? undefined : snapshot.entities[id]);
      const state = this.sim.getPlayerMotion(client.sessionId);
      if (motion && state) {
        // With the bookkeeping prediction cannot follow (a stagger, exhaustion; ADR 0031).
        const exact = { ...motion, ...motionBookkeeping(state) };
        client.sendBytes('MOTION', encodeMotion(frame.tick, exact)); // before its snapshot
      }
    }
    client.sendBytes('SNAPSHOT', bytes);
  }

  /** Untrusted input: sanitized, then queued in the sim, which ignores already-applied seqs. */
  private receiveInput(client: Client, message: unknown): void {
    const sim = this.sim;
    const m = message as { commands?: unknown; ackTick?: unknown } | null;
    // The newest snapshot the client decoded rides along with its inputs (ADR 0027).
    if (m?.ackTick !== undefined) this.streams.get(client.sessionId)?.ack(m.ackTick);
    if (!sim || this.lobby.phase !== 'IN_GAME') return;
    const commands = sanitizeInputBatch(m?.commands);
    for (const cmd of commands) sim.applyInput(client.sessionId, cmd);
  }

  /**
   * Intents are always answered, so clients never hang on a request. Lobby intents go to the
   * lobby rules; in-game intents (inventory, ...) go to the sim, which decides the outcome.
   */
  private receiveIntent(client: Client, message: unknown): void {
    const m = message as { requestId?: unknown; intent?: unknown } | null;
    const requestId = m?.requestId;
    if (!Number.isSafeInteger(requestId)) return;
    const intent = asIntent(m?.intent);
    const comms = intent ? this.commsIntent(client, intent) : null;
    const outcome = intent
      ? (comms ??
        this.lobby.handleIntent(client.sessionId, intent) ??
        this.gameIntent(client, intent))
      : null;
    const result: IntentResultMessage = {
      type: 'INTENT_RESULT',
      requestId: requestId as number,
      ok: outcome?.ok ?? false,
    };
    if (!outcome) result.reason = intent ? 'UNSUPPORTED_INTENT' : 'INVALID_MESSAGE';
    else if (!outcome.ok) result.reason = outcome.reason;
    else if (intent?.type === 'SET_APPEARANCE') {
      this.sim?.setPlayerAppearance(client.sessionId, intent.appearance);
    } else if (intent?.type === 'START_GAME') this.startClock();
    client.send(result.type, result);
    if (comms?.ok) {
      this.broadcastEvents(comms.events);
      for (const event of comms.events) this.infiltrator?.observe(event);
    }
    this.publishLobby();
  }

  /** Chat and pings go to the comms rules (null for other intents). */
  private commsIntent(client: Client, intent: Intent) {
    const playerId = client.sessionId;
    const sim = this.sim;
    const inGame = sim !== null && this.lobby.phase === 'IN_GAME';
    return routeCommsIntent(
      this.comms,
      {
        playerId,
        displayName:
          this.lobby.state().players.find((p) => p.playerId === playerId)?.displayName ?? '',
        origin: () => {
          const entityId = inGame ? sim.playerEntity(playerId) : undefined;
          const at = entityId === undefined ? undefined : sim?.getPlayerMotion(playerId);
          return entityId === undefined || !at ? null : { entityId, x: at.x, y: at.y, z: at.z };
        },
      },
      intent,
      this.commsTime(),
    );
  }

  /**
   * If the Hollowman's rules want a line now, have the voice write it (a model call or a
   * fallback line, never blocking the tick), then hand it back to the rules, which turn it into
   * an ordinary chat message (or drop it, if he was silenced or switched off meanwhile).
   */
  private hollowmanTurn(sim: Sim): void {
    const infiltrator = this.infiltrator;
    const voice = this.voice;
    if (!infiltrator || !voice) return;
    const turn = infiltrator.update({
      ...this.commsTime(),
      day: sim.phaseClock.day,
      phase: sim.phase,
      campTier: CAMP_TIER,
    });
    if (!turn) return;
    void voice.write(turn).then((words) => {
      if (this.disposed) return;
      const event = infiltrator.deliver(
        turn.turnId,
        words?.text ?? null,
        words?.source ?? 'FALLBACK',
        this.commsTime(),
        this.comms,
      );
      if (!event) return;
      this.broadcastEvents([event]);
      infiltrator.observe(event);
    });
  }

  private commsTime() {
    return { nowMs: GameRoom.commsClock(), tick: this.sim?.tick ?? 0 };
  }

  private broadcastEvents(events: EventsMessage['events']): void {
    if (events.length > 0)
      this.broadcast('EVENTS', { type: 'EVENTS', events } satisfies EventsMessage);
  }

  /**
   * The game just started: its pace comes from the lobby's session length, and every client
   * learns the clock (they joined in the lobby, before it was set).
   */
  private startClock(): void {
    const sim = this.requireSim();
    sim.setSessionLength(this.lobby.settings.sessionLength);
    // "The Hollowman listens" is fixed with the other settings once the game starts.
    this.infiltrator?.setEnabled(this.lobby.settings.hollowmanListens);
    this.broadcast('EVENTS', { type: 'EVENTS', events: [sim.phaseSync()] } satisfies EventsMessage);
  }

  /** In-game intents are decided by the sim (null: no handler, or the game has not started). */
  private gameIntent(client: Client, intent: Intent) {
    if (!this.sim || this.lobby.phase !== 'IN_GAME') return null;
    return this.sim.handleIntent(client.sessionId, intent);
  }

  override onDispose(): void {
    this.disposed = true;
    gameCodes.release(this.roomId);
    this.sim?.dispose();
    this.sim = null;
  }

  /** The room's lobby (tests). */
  get lobbyState() {
    return this.lobby.state();
  }

  /** The room's Hollowman rules (tests). */
  get hollowman(): Infiltrator | null {
    return this.infiltrator;
  }

  /** The room's sim (tests and later adapters). */
  get game(): Sim {
    return this.requireSim();
  }

  private requireSim(): Sim {
    if (!this.sim) throw new GameError('INTERNAL');
    return this.sim;
  }
}
