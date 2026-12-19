import { Room, matchMaker, type Client } from '@colyseus/core';
import {
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  RECONNECT_WINDOW_MS,
  TICK_MS,
  normalizeDisplayName,
  sanitizeInputBatch,
  type IntentResultMessage,
  type JoinGameOptions,
  type WelcomeMessage,
} from '@fch/protocol';
import { createSim, initSim, type Sim } from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { randomBytes } from 'node:crypto';
import { GameCodeAllocator } from '../game-codes';
import { GameError } from '../game-errors';
import { FullSnapshotEncoder, type SnapshotEncoder } from './snapshot-encoder';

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
  return { protocolVersion: o.protocolVersion, displayName: normalizeDisplayName(o.displayName) };
}

/**
 * One multiplayer game. The room id *is* the game code, so a code resolves to its room with a
 * plain id lookup. The room is a thin adapter: it owns a sim, steps it at the server tick rate,
 * and maps clients to sim players. Game rules live in `@fch/sim`.
 */
export class GameRoom extends Room {
  /**
   * How long a dropped player's seat and entity are kept. A static so tests can shorten it;
   * the game always uses `RECONNECT_WINDOW_MS`.
   */
  static reconnectWindowMs = RECONNECT_WINDOW_MS;
  override maxClients = MAX_PLAYERS;
  /** Inputs arrive at 20 Hz; anything far above that is abuse and disconnects the client. */
  override maxMessagesPerSecond = MAX_CLIENT_MESSAGES_PER_SECOND;
  private sim: Sim | null = null;
  private readonly encoders = new Map<string, SnapshotEncoder>();

  /** Runs before a seat is reserved (on host and on join). */
  static override async onAuth(_token: string, options: unknown): Promise<true> {
    validateJoinOptions(options);
    return true;
  }

  override async onCreate(): Promise<void> {
    // The code stays reserved in this process until the room is disposed.
    const code = await gameCodes.allocate();
    try {
      this.roomId = code;
      // Private rooms are reachable only by id (code), never by `join`/`joinOrCreate` matchmaking.
      await this.setPrivate(true);
      await initSim();
      // The shared placeholder arena until worldgen builds the world from the seed.
      this.sim = createSim({
        seed: newRoomSeed(),
        mode: 'MULTIPLAYER',
        staticWorld: testStaticWorld(),
      });
      this.setSimulationInterval((deltaMs) => this.update(deltaMs), TICK_MS);
      this.onMessage('INPUT', (client, message: unknown) => this.receiveInput(client, message));
      this.onMessage('INTENT', (client, message: unknown) => this.receiveIntent(client, message));
    } catch (error) {
      gameCodes.release(code);
      throw error;
    }
  }

  override onJoin(client: Client, options: unknown): void {
    const sim = this.requireSim();
    const { displayName } = validateJoinOptions(options);
    sim.addPlayer(client.sessionId, { displayName });
    this.welcome(client);
  }

  /**
   * The connection dropped without the player leaving (network loss, closed tab, reload).
   * Their seat and entity are kept for the reconnect window; the entity stands idle meanwhile.
   * When the window runs out, Colyseus calls `onLeave` and the player is removed.
   */
  override onDrop(client: Client): void {
    this.encoders.delete(client.sessionId);
    this.sim?.setPlayerConnected(client.sessionId, false);
    void this.allowReconnection(client, GameRoom.reconnectWindowMs / 1000).catch(() => undefined);
  }

  /** Same session id, so the same sim player and entity, with every component intact. */
  override onReconnect(client: Client): void {
    this.requireSim().setPlayerConnected(client.sessionId, true);
    this.welcome(client);
  }

  /** Left on purpose, or the reconnect window ran out. */
  override onLeave(client: Client): void {
    this.encoders.delete(client.sessionId);
    this.sim?.removePlayer(client.sessionId);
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
  }

  /** Advance the sim; after any tick ran, publish state and events. */
  private update(deltaMs: number): void {
    const sim = this.sim;
    if (!sim || sim.step(deltaMs / 1000) === 0) return;
    const snapshot = sim.snapshot();
    for (const client of this.clients) this.sendSnapshot(client, snapshot);
    const events = sim.events.drain();
    if (events.length > 0) this.broadcast('EVENTS', { type: 'EVENTS', events });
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
    if (!sim) return;
    const commands = sanitizeInputBatch((message as { commands?: unknown } | null)?.commands);
    for (const cmd of commands) sim.applyInput(client.sessionId, cmd);
  }

  /**
   * Intents are answered so clients never hang on a request. No intent handlers exist in the
   * sim yet; issues that add intents route them to the sim here.
   */
  private receiveIntent(client: Client, message: unknown): void {
    const requestId = (message as { requestId?: unknown } | null)?.requestId;
    if (!Number.isSafeInteger(requestId)) return;
    const result: IntentResultMessage = {
      type: 'INTENT_RESULT',
      requestId: requestId as number,
      ok: false,
      reason: 'UNSUPPORTED_INTENT',
    };
    client.send(result.type, result);
  }

  override onDispose(): void {
    gameCodes.release(this.roomId);
    this.sim?.dispose();
    this.sim = null;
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
