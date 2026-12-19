import { Writable } from 'node:stream';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker } from '@colyseus/core';
import {
  GAME_CODE_ALPHABET,
  HOST_GAME_PATH,
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  isValidGameCode,
  joinGamePath,
  type GameErrorResponse,
  type InputCommand,
  type IntentResultMessage,
  type JoinGameResponse,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createGameServer, type GameServer } from '../src/app';
import { loadConfig } from '../src/config';
import { createLogger } from '../src/logger';
import type { GameRoom } from '../src/rooms/game-room';

const quiet = new Writable({ write: (_c, _e, done) => done() });
const OPTIONS = { displayName: 'Tester', protocolVersion: PROTOCOL_VERSION };

let server: GameServer;
let base: string;
let client: Client;
const open: ClientRoom[] = [];

beforeAll(async () => {
  const config = loadConfig({ PORT: '0', HOST: '127.0.0.1', LOG_LEVEL: 'silent' });
  server = createGameServer(config, createLogger('silent', quiet));
  const port = await server.listen();
  base = `http://127.0.0.1:${port}`;
  client = new Client(base);
});

afterEach(async () => {
  await Promise.all(open.splice(0).map((room) => room.leave(true).catch(() => undefined)));
});

afterAll(async () => {
  await server.shutdown();
});

async function post(path: string, body: unknown): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

/** Consume a reservation and wait for the WELCOME message. */
async function connect(
  reservation: unknown,
): Promise<{ room: ClientRoom; welcome: WelcomeMessage }> {
  const room = await client.consumeSeatReservation(reservation as never);
  open.push(room);
  const welcome = await new Promise<WelcomeMessage>((resolve) =>
    room.onMessage('WELCOME', (msg: WelcomeMessage) => resolve(msg)),
  );
  return { room, welcome };
}

async function host(name = 'Host') {
  const { status, json } = await post(HOST_GAME_PATH, { ...OPTIONS, displayName: name });
  expect(status).toBe(200);
  const { code, reservation } = json as JoinGameResponse;
  return { code, ...(await connect(reservation)) };
}

async function joinCode(code: string, name = 'Guest') {
  return post(joinGamePath(code), { ...OPTIONS, displayName: name });
}

function serverRoom(code: string): GameRoom {
  return matchMaker.getLocalRoomById(code) as GameRoom;
}

function expectError(res: { status: number; json: unknown }, status: number, code: string) {
  expect(res.status).toBe(status);
  expect((res.json as GameErrorResponse).error.code).toBe(code);
  expect((res.json as GameErrorResponse).error.message).toMatch(/\w/);
}

describe('GameRoom', () => {
  it('hosts a room addressed by a fresh 6-character code', async () => {
    const { code, welcome } = await host();
    expect(isValidGameCode(code)).toBe(true);
    expect([...code].every((ch) => GAME_CODE_ALPHABET.includes(ch))).toBe(true);
    expect(welcome).toMatchObject({
      type: 'WELCOME',
      protocolVersion: PROTOCOL_VERSION,
      mode: 'MULTIPLAYER',
      code,
    });
    expect(welcome.seed).toMatch(/^[0-9a-f]{16}$/);
  });

  it('gives concurrently hosted rooms distinct codes and seeds', async () => {
    const games = await Promise.all([host('A'), host('B'), host('C')]);
    expect(new Set(games.map((g) => g.code)).size).toBe(3);
    expect(new Set(games.map((g) => g.welcome.seed)).size).toBe(3);
  });

  it('joins by code, case-insensitively and with separators', async () => {
    const { code } = await host();
    const messy = ` ${code.slice(0, 3).toLowerCase()}-${code.slice(3)} `;
    const res = await joinCode(messy);
    expect(res.status).toBe(200);
    const { welcome } = await connect((res.json as JoinGameResponse).reservation);
    expect(welcome.code).toBe(code);
    expect((res.json as JoinGameResponse).code).toBe(code);
  });

  it('adds players to the sim on join and removes them on leave', async () => {
    const { code, welcome: hostWelcome } = await host();
    const res = await joinCode(code, 'Guest');
    const guest = await connect((res.json as JoinGameResponse).reservation);
    const sim = serverRoom(code).game;
    expect(sim.hasPlayer(hostWelcome.playerId)).toBe(true);
    expect(sim.hasPlayer(guest.welcome.playerId)).toBe(true);
    const entity = sim.snapshot().entities[guest.welcome.entityId];
    expect(entity?.player?.displayName).toBe('Guest');

    await guest.room.leave(true);
    await expect.poll(() => sim.hasPlayer(guest.welcome.playerId)).toBe(false);
    expect(sim.hasPlayer(hostWelcome.playerId)).toBe(true);
  });

  it('steps the sim at the server tick rate', async () => {
    const { code } = await host();
    const sim = serverRoom(code).game;
    const start = sim.tick;
    await new Promise((resolve) => setTimeout(resolve, 500));
    // 20 Hz → ~10 ticks in 500 ms; allow scheduler slack.
    expect(sim.tick - start).toBeGreaterThanOrEqual(6);
    expect(sim.tick - start).toBeLessThanOrEqual(14);
  });

  it(`caps rooms at ${MAX_PLAYERS} players and rejects the next with ROOM_FULL`, async () => {
    const { code } = await host();
    for (let i = 1; i < MAX_PLAYERS; i++) {
      const res = await joinCode(code, `P${i}`);
      expect(res.status).toBe(200);
      await connect((res.json as JoinGameResponse).reservation);
    }
    expect(serverRoom(code).clients.length).toBe(MAX_PLAYERS);
    expectError(await joinCode(code, 'Eleventh'), 409, 'ROOM_FULL');
    // The Colyseus route is capped too, not just our endpoint.
    await expect(client.joinById(code, OPTIONS)).rejects.toThrow();
    expect(serverRoom(code).game.snapshot().entities).toSatisfy(
      (entities: object) => Object.keys(entities).length === MAX_PLAYERS,
    );
  });

  it('returns INVALID_CODE for malformed and unknown codes', async () => {
    expectError(await joinCode('NOPE'), 404, 'INVALID_CODE');
    expectError(await joinCode('ABCDE0'), 404, 'INVALID_CODE'); // 0 is not in the alphabet
    let unused = 'ZZZZZZ';
    while (matchMaker.getLocalRoomById(unused)) unused = unused === 'ZZZZZZ' ? 'YYYYYY' : 'XXXXXX';
    expectError(await joinCode(unused), 404, 'INVALID_CODE');
  });

  it('rejects incompatible clients with VERSION_MISMATCH', async () => {
    expectError(await post(HOST_GAME_PATH, { displayName: 'Old' }), 426, 'VERSION_MISMATCH');
    const { code } = await host();
    expectError(
      await post(joinGamePath(code), { displayName: 'Old', protocolVersion: 0 }),
      426,
      'VERSION_MISMATCH',
    );
  });

  it('cannot be found by public matchmaking (code required)', async () => {
    await host();
    await expect(client.join('game', OPTIONS)).rejects.toThrow();
  });

  it('frees the code when the last player leaves', async () => {
    const { code, room } = await host();
    await room.leave(true);
    await expect.poll(() => matchMaker.getLocalRoomById(code)).toBeUndefined();
    expectError(await joinCode(code), 404, 'INVALID_CODE');
  });
});

describe('join endpoint input handling', () => {
  it('treats a malformed percent-encoding as INVALID_CODE', async () => {
    const res = await fetch(`${base}/games/%E0%A4%A/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(OPTIONS),
    });
    expect(res.status).toBe(404);
  });
});

describe('GameRoom messages', () => {
  function forward(seq: number): InputCommand {
    return { seq, tick: seq, moveX: 0, moveY: 1, yaw: 0, pitch: 0, buttons: 0 };
  }

  it('sends a full snapshot on join and every tick, with the input ack', async () => {
    const { room, welcome } = await host();
    const snapshots: SnapshotMessage[] = [];
    room.onMessage('SNAPSHOT', (msg: SnapshotMessage) => snapshots.push(msg));
    await expect.poll(() => snapshots.length).toBeGreaterThan(3);
    const first = snapshots[0] as SnapshotMessage;
    expect(first.baseTick).toBeNull();
    expect(first.entities[welcome.entityId]?.player?.playerId).toBe(welcome.playerId);
    const ticks = snapshots.map((s) => s.tick);
    expect(ticks).toEqual([...ticks].sort((a, b) => a - b));

    // Resent batches overlap; the sim applies each seq once, and acks the latest.
    room.send('INPUT', { type: 'INPUT', commands: [forward(1), forward(2)] });
    room.send('INPUT', { type: 'INPUT', commands: [forward(2), forward(3)] });
    await expect.poll(() => snapshots.at(-1)?.ack).toBe(3);
    const z = snapshots.at(-1)?.entities[welcome.entityId]?.transform?.z ?? 0;
    const startZ = first.entities[welcome.entityId]?.transform?.z ?? 0;
    expect(z).toBeLessThan(startZ); // yaw 0 faces -Z
  });

  it('ignores malformed input', async () => {
    const { code, room, welcome } = await host();
    room.send('INPUT', {
      type: 'INPUT',
      commands: [{ seq: 'x' }, null, { ...forward(1), moveY: NaN }],
    });
    room.send('INPUT', 'garbage');
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(serverRoom(code).game.lastProcessedInput(welcome.playerId)).toBe(0);
  });

  it('answers every intent so clients never hang', async () => {
    const { room } = await host();
    const result = new Promise<IntentResultMessage>((resolve) =>
      room.onMessage('INTENT_RESULT', (msg: IntentResultMessage) => resolve(msg)),
    );
    room.send('INTENT', { type: 'INTENT', requestId: 7, intent: { type: 'CHAT', text: 'hi' } });
    expect(await result).toMatchObject({ requestId: 7, ok: false, reason: 'UNSUPPORTED_INTENT' });
  });
});
