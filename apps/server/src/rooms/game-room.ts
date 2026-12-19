import { Room, matchMaker, type Client } from '@colyseus/core';
import {
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  TICK_MS,
  normalizeDisplayName,
  type JoinGameOptions,
  type WelcomeMessage,
} from '@fch/protocol';
import { createSim, initSim, type Sim } from '@fch/sim';
import { randomBytes } from 'node:crypto';
import { GameCodeAllocator } from '../game-codes';
import { GameError } from '../game-errors';

/**
 * Shared across rooms in this process. Codes of live rooms here stay reserved in the allocator;
 * `isTaken` also asks the matchmaker, which covers rooms on other processes.
 */
export const gameCodes = new GameCodeAllocator(
  async (code) => (await matchMaker.query({ roomId: code })).length > 0,
);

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
  override maxClients = MAX_PLAYERS;
  private sim: Sim | null = null;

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
      this.sim = createSim({ seed: newRoomSeed(), mode: 'MULTIPLAYER' });
      this.setSimulationInterval((deltaMs) => this.sim?.step(deltaMs / 1000), TICK_MS);
    } catch (error) {
      gameCodes.release(code);
      throw error;
    }
  }

  override onJoin(client: Client, options: unknown): void {
    const sim = this.requireSim();
    const { displayName } = validateJoinOptions(options);
    const entityId = sim.addPlayer(client.sessionId, { displayName });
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
  }

  override onLeave(client: Client): void {
    this.sim?.removePlayer(client.sessionId);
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
