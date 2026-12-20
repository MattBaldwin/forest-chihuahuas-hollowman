import { Room, matchMaker, type Client } from '@colyseus/core';
import {
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  RECONNECT_WINDOW_MS,
  TICK_MS,
  eventsFor,
  normalizeDisplayName,
  sanitizeAppearance,
  sanitizeInputBatch,
  type EventsMessage,
  type Intent,
  type IntentResultMessage,
  type JoinGameOptions,
  type LobbyMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import { Lobby, createSim, initSim, type Sim } from '@fch/sim';
import { randomBytes } from 'node:crypto';
import { GameCodeAllocator } from '../game-codes';
import { GameError } from '../game-errors';
import { roomWorld } from '../world';
import { FullSnapshotEncoder, type SnapshotEncoder } from './snapshot-encoder';
import { RoomTickMetrics, type RoomTickReport } from './tick-metrics';

/**
 * Shared across rooms in this process. Codes of live rooms here stay reserved in the allocator;
 * `isTaken` also asks the matchmaker, which covers rooms on other processes.
 */
export const gameCodes = new GameCodeAllocator(
  async (code) => (await matchMaker.query({ roomId: code })).length > 0,
);

export const MAX_CLIENT_MESSAGES_PER_SECOND = 60;

/** A fresh room seed: 64 bits of entropy as hex. Every system's RNG forks from it. */
export function newRoomSeed(): string {
  return randomBytes(8).toString('hex');
}

/** Reject anything that is not a compatible host/join request. */
export function validateJoinOptions(options: unknown): JoinGameOptions {
  const o = (options ?? {}) as Partial<JoinGameOptions>;
  if (o.protocolVersion !== PROTOCOL_VERSION) throw new GameError('VERSION_MISMATCH');
  return {
    protocolVersion: o.protocolVersion,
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
  /** Generating the room's world from its seed. */
  worldgenMs: number;
  /** All of `onCreate`: code, sim and physics init, worldgen, sim creation. */
  createMs: number;
}

export class GameRoom extends Room {
  /**
   * How long a dropped player's seat and entity are kept. A static so tests can shorten it;
   * the game always uses `RECONNECT_WINDOW_MS`.
   */
  static reconnectWindowMs = RECONNECT_WINDOW_MS;
  /** Where each room's periodic tick-time summary goes (#156). The server sets it to its logger. */
  static tickReporter: ((report: RoomTickReport) => void) | null = null;
  /** Where each room's creation time goes (#169): the whole of `onCreate`, and worldgen in it. */
  static createdReporter: ((report: RoomCreatedReport) => void) | null = null;
  override maxClients = MAX_PLAYERS;
  /** Inputs arrive at 20 Hz; anything far above that is abuse and disconnects the client. */
  override maxMessagesPerSecond = MAX_CLIENT_MESSAGES_PER_SECOND;
  private sim: Sim | null = null;
  private readonly lobby = new Lobby();
  /** Lobby version last broadcast, and the metadata last published. */
  private lobbySent = -1;
  private acceptingSent: boolean | null = null;
  private readonly encoders = new Map<string, SnapshotEncoder>();
  private readonly tickMetrics = new RoomTickMetrics();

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
      const world = roomWorld(seed);
      const worldgenMs = performance.now() - worldgenStarted;
      this.sim = createSim({
        seed,
        mode: 'MULTIPLAYER',
        world,
        profiler: this.tickMetrics.profiler,
      });
      this.publishLobby();
      this.setSimulationInterval((deltaMs) => this.update(deltaMs), TICK_MS);
      this.onMessage('INPUT', (client, message: unknown) => this.receiveInput(client, message));
      this.onMessage('INTENT', (client, message: unknown) => this.receiveIntent(client, message));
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
    this.encoders.delete(client.sessionId);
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
    this.encoders.delete(client.sessionId);
    this.sim?.removePlayer(client.sessionId);
    this.lobby.leave(client.sessionId);
    this.publishLobby();
  }

  /** WELCOME, then a full snapshot right away so the client can render before the next tick. */
  private welcome(client: Client): void {
    const sim = this.requireSim();
    const entityId = sim.playerEntity(client.sessionId);
    if (entityId === undefined) throw new GameError('INTERNAL');
    this.encoders.set(client.sessionId, new FullSnapshotEncoder());
    const welcome: WelcomeMessage = {
      type: 'WELCOME',
      protocolVersion: PROTOCOL_VERSION,
      playerId: client.sessionId,
      entityId,
      mode: sim.mode,
      code: this.roomId,
      seed: String(sim.seed),
      tick: sim.tick,
    };
    client.send(welcome.type, welcome);
    this.sendSnapshot(client, sim.snapshot());
    // A fresh client (join, reconnect, reload) needs its private inventory and equipment once.
    const sync = [sim.inventorySync(client.sessionId), sim.equipmentSync(client.sessionId)].filter(
      (e) => e !== undefined,
    );
    if (sync.length > 0) {
      client.send('EVENTS', { type: 'EVENTS', events: sync } satisfies EventsMessage);
    }
    const lobby: LobbyMessage = { type: 'LOBBY', lobby: this.lobby.state() };
    client.send(lobby.type, lobby);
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
    const report = this.tickMetrics.collect(this.roomId, this.clients.length);
    if (report) GameRoom.tickReporter?.(report);
    const snapshot = sim.snapshot();
    for (const client of this.clients) this.sendSnapshot(client, snapshot);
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

  private sendSnapshot(client: Client, snapshot: ReturnType<Sim['snapshot']>): void {
    const encoder = this.encoders.get(client.sessionId);
    if (!encoder || !this.sim) return;
    const message = encoder.encode(snapshot, this.sim.lastProcessedInput(client.sessionId));
    client.send(message.type, message);
  }

  /** Untrusted input: sanitized, then queued in the sim, which ignores already-applied seqs. */
  private receiveInput(client: Client, message: unknown): void {
    const sim = this.sim;
    if (!sim || this.lobby.phase !== 'IN_GAME') return;
    const commands = sanitizeInputBatch((message as { commands?: unknown } | null)?.commands);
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
    const outcome = intent
      ? (this.lobby.handleIntent(client.sessionId, intent) ?? this.gameIntent(client, intent))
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
    }
    client.send(result.type, result);
    this.publishLobby();
  }

  /** In-game intents are decided by the sim (null: no handler, or the game has not started). */
  private gameIntent(client: Client, intent: Intent) {
    if (!this.sim || this.lobby.phase !== 'IN_GAME') return null;
    return this.sim.handleIntent(client.sessionId, intent);
  }

  override onDispose(): void {
    gameCodes.release(this.roomId);
    this.sim?.dispose();
    this.sim = null;
  }

  /** The room's lobby (tests). */
  get lobbyState() {
    return this.lobby.state();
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
