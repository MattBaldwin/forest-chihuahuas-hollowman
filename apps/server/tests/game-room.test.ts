import { Writable } from 'node:stream';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { matchMaker } from '@colyseus/core';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_LOBBY_SETTINGS,
  GAME_CODE_ALPHABET,
  HOST_GAME_PATH,
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  RosterView,
  SnapshotAssembler,
  SnapshotDecoder,
  decodeMotion,
  emptyInput,
  isValidGameCode,
  joinGamePath,
  type EventsMessage,
  type GameErrorResponse,
  type InputCommand,
  type IntentResultMessage,
  type Intent,
  type JoinGameOptions,
  type JoinGameResponse,
  type SimEvent,
  type LobbyMessage,
  type LobbyState,
  type MotionMessage,
  type RosterMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import { loadGameContent, worldContent } from '@fch/content';
import { generateWorld, sceneryFingerprint, type WorldData } from '@fch/worldgen';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createGameServer, type GameServer } from '../src/app';
import { loadConfig } from '../src/config';
import { voiceFactory } from '../src/hollowman/voice-factory';
import { createLogger } from '../src/logger';
import { serverWorldVersion, worldgenContent } from '../src/world';
import { roomWorldOffThread, worldgenPool } from '../src/worldgen/pool';
import {
  GameRoom,
  MOTION_MIN_INTERVAL_TICKS,
  validateJoinOptions,
  type RoomCreatedReport,
} from '../src/rooms/game-room';

// The one test that compares the server's world with a client's generates the full world twice,
// which takes a few seconds on a loaded CI runner.
vi.setConfig({ testTimeout: 30_000 });

/**
 * The world rooms build in these tests (#186): the real generator from the room's own seed, minus
 * trees and undergrowth and at a coarser grid, so hosting a room costs ~80 ms instead of ~750 ms
 * (several times that on a loaded CI runner). Only the test that compares the server's world with
 * a client's uses the full `roomWorld`.
 */
function testWorld(seed: string): WorldData {
  return generateWorld({ seed, ...worldgenContent(), vegetation: false, cellSize: 8 });
}

const DEFAULT_WORLD_FOR = GameRoom.worldFor;

const quiet = new Writable({ write: (_c, _e, done) => done() });
const OPTIONS: JoinGameOptions = {
  displayName: 'Tester',
  protocolVersion: PROTOCOL_VERSION,
  ...serverWorldVersion(),
};

let server: GameServer;
let base: string;
let client: Client;
const open: ClientRoom[] = [];

beforeAll(async () => {
  GameRoom.worldFor = testWorld;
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
  GameRoom.worldFor = DEFAULT_WORLD_FOR;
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

type Snapshots = SnapshotMessage[] & {
  stats: { keyframes: number; deltas: number; bytes: number[] };
  listeners: ((m: SnapshotMessage) => void)[];
};
const decoded = new WeakMap<ClientRoom, Snapshots>();

/**
 * A room's snapshots, decoded from the binary wire format (ADR 0027) the way the client does it,
 * each acknowledged so the server sends deltas. `connect` starts this before WELCOME, so the
 * roster and the first keyframe are never missed; later calls return the same list.
 */
function snapshotsOf(room: ClientRoom, onSnapshot?: (m: SnapshotMessage) => void): Snapshots {
  let list = decoded.get(room);
  if (!list) {
    const roster = new RosterView();
    const assembler = new SnapshotAssembler(roster);
    const decoder = new SnapshotDecoder();
    const snapshots: Snapshots = Object.assign([] as SnapshotMessage[], {
      stats: { keyframes: 0, deltas: 0, bytes: [] as number[] },
      listeners: [] as ((m: SnapshotMessage) => void)[],
    });
    room.onMessage('ROSTER', (m: RosterMessage) => roster.apply(m));
    let motion: MotionMessage | null = null;
    room.onMessage('MOTION', (bytes: Uint8Array) => (motion = decodeMotion(bytes)));
    room.onMessage('SNAPSHOT', (bytes: Uint8Array) => {
      snapshots.stats.bytes.push(bytes.length);
      const d = decoder.decode(bytes);
      if (!d) return;
      if (d.keyframe) snapshots.stats.keyframes++;
      else snapshots.stats.deltas++;
      const message = assembler.assemble(d);
      if (motion?.tick === d.tick) message.motion = motion.motion;
      motion = null;
      snapshots.push(message);
      room.send('ACK', { type: 'ACK', tick: d.tick });
      for (const listener of snapshots.listeners) listener(message);
    });
    decoded.set(room, snapshots);
    list = snapshots;
  }
  if (onSnapshot) list.listeners.push(onSnapshot);
  return list;
}

/** Consume a reservation and wait for the WELCOME message. */
async function connect(
  reservation: unknown,
): Promise<{ room: ClientRoom; welcome: WelcomeMessage }> {
  const room = await client.consumeSeatReservation(reservation as never);
  open.push(room);
  snapshotsOf(room);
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

let nextRequestId = 1;
function intent(room: ClientRoom, body: Intent): number {
  const requestId = nextRequestId++;
  room.send('INTENT', { type: 'INTENT', requestId, intent: body });
  return requestId;
}

/** Resolves with the INTENT_RESULT for `requestId`. */
function resultOf(room: ClientRoom, requestId: number): Promise<IntentResultMessage> {
  return new Promise((resolve) => {
    const off = room.onMessage('INTENT_RESULT', (msg: IntentResultMessage) => {
      if (msg.requestId !== requestId) return;
      off();
      resolve(msg);
    });
  });
}

/** The host readies up and starts the game. */
async function startGame(code: string, hostRoom: ClientRoom): Promise<void> {
  intent(hostRoom, { type: 'SET_READY', ready: true });
  intent(hostRoom, { type: 'START_GAME' });
  await expect.poll(() => serverRoom(code).lobbyState.phase).toBe('IN_GAME');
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

  it('builds the full world by default, on a worldgen worker', () => {
    // Read before `beforeAll` swaps it: the game must never run on the test world (#186), nor
    // generate it on the thread that ticks the rooms (#149).
    expect(DEFAULT_WORLD_FOR).toBe(roomWorldOffThread);
  });

  it('builds its world from the seed, exactly as a client rebuilds it from WELCOME', async () => {
    GameRoom.worldFor = DEFAULT_WORLD_FOR;
    let hosted: Awaited<ReturnType<typeof host>>;
    try {
      hosted = await host();
    } finally {
      GameRoom.worldFor = testWorld;
    }
    const { code, welcome } = hosted;
    const terrain = serverRoom(code).game.terrain!;
    // Built on a worker thread, not this one.
    expect(worldgenPool.builtBy.get(terrain.world)).toBeGreaterThan(0);
    // What a client does with the seed it was sent.
    const client = generateWorld({ seed: welcome.seed, ...worldContent(loadGameContent()) });
    expect(terrain.world.seed).toBe(welcome.seed);
    expect(Array.from(terrain.world.heightmap.heights)).toEqual(
      Array.from(client.heightmap.heights),
    );
    expect(terrain.world.features).toEqual(client.features);
    expect(terrain.world.logs).toEqual(client.logs);
    // Trees, rocks and sites too: their colliders are part of the authority's world.
    expect(sceneryFingerprint(terrain.world)).toBe(sceneryFingerprint(client));
    expect(terrain.world.trees.x.length).toBeGreaterThan(1000);
    expect(terrain.zoneAt(0, 0).id).toBe('zone.campground-edge');
  });

  it('reports how long it took to create, worldgen included', async () => {
    const reports: RoomCreatedReport[] = [];
    GameRoom.createdReporter = (report) => reports.push(report);
    try {
      const { code } = await host();
      expect(reports).toHaveLength(1);
      const report = reports[0]!;
      expect(report.code).toBe(code);
      expect(report.worldgenMs).toBeGreaterThanOrEqual(0);
      expect(report.createMs).toBeGreaterThanOrEqual(report.worldgenMs);
    } finally {
      GameRoom.createdReporter = null;
    }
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

  it('ignores a test start a client sends: every multiplayer game starts new (#306)', async () => {
    const scenario = {
      scenario: 'start-scenario.endgame',
      start: {
        day: 28,
        players: { any: { xp: 9999, inventory: [{ itemId: 'item.wood', count: 5 }] } },
      },
    };
    expect(validateJoinOptions({ ...OPTIONS, ...scenario })).toEqual(validateJoinOptions(OPTIONS));
    const { status, json } = await post(HOST_GAME_PATH, { ...OPTIONS, ...scenario });
    expect(status).toBe(200);
    const { code, reservation } = json as JoinGameResponse;
    const { room, welcome } = await connect(reservation);
    await startGame(code, room);
    const sim = serverRoom(code).game;
    expect(sim.phaseClock.day).toBe(1);
    expect(sim.getProgression(welcome.playerId)).toMatchObject({ level: 1, xp: 0 });
    expect(sim.getInventory(welcome.playerId)?.slots.every((s) => s === null)).toBe(true);
    expect(sim.stash.get().slots.every((s) => s === null)).toBe(true);
  });

  it('steps the sim at the server tick rate once the game has started', async () => {
    const { code, room } = await host();
    const sim = serverRoom(code).game;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sim.tick).toBe(0); // the lobby: no simulation yet
    await startGame(code, room);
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
      await post(joinGamePath(code), { ...OPTIONS, displayName: 'Old', protocolVersion: 0 }),
      426,
      'VERSION_MISMATCH',
    );
  });

  it('rejects clients with another worldgen or world content with VERSION_MISMATCH (#149)', async () => {
    const { code } = await host();
    const ours = serverWorldVersion();
    const stale: Partial<JoinGameOptions>[] = [
      { worldgenVersion: ours.worldgenVersion - 1 },
      { worldContentHash: '0123456789abcdef' },
      { worldgenVersion: undefined, worldContentHash: undefined },
    ];
    for (const change of stale) {
      const body = { ...OPTIONS, ...change };
      expectError(await post(HOST_GAME_PATH, body), 426, 'VERSION_MISMATCH');
      expectError(await post(joinGamePath(code), body), 426, 'VERSION_MISMATCH');
    }
    // A direct Colyseus join is checked too.
    await expect(
      client.joinById(code, { ...OPTIONS, worldContentHash: 'stale' }),
    ).rejects.toThrow();
  });

  it('tells clients its worldgen version and content hash in WELCOME', async () => {
    const { welcome } = await host();
    expect(welcome).toMatchObject(serverWorldVersion());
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

describe('reconnection', () => {
  const WINDOW_MS = GameRoom.reconnectWindowMs;
  afterEach(() => {
    GameRoom.reconnectWindowMs = WINDOW_MS;
  });

  /** Resolves with the next WELCOME on this room. */
  const nextWelcome = (room: ClientRoom) =>
    new Promise<WelcomeMessage>((resolve) => {
      const off = room.onMessage('WELCOME', (msg: WelcomeMessage) => {
        off();
        resolve(msg);
      });
    });

  /** Host plus a guest who walked a little, so their state differs from a fresh spawn. */
  async function gameWithGuest() {
    const game = await host();
    const res = await joinCode(game.code, 'Guest');
    const guest = await connect((res.json as JoinGameResponse).reservation);
    const sim = serverRoom(game.code).game;
    const id = guest.welcome.playerId;
    await startGame(game.code, game.room);
    for (let seq = 1; seq <= 10; seq++) {
      const cmd: InputCommand = { ...emptyInput(seq, 0), moveX: 1, yaw: 1.25 };
      guest.room.send('INPUT', { type: 'INPUT', commands: [cmd] });
    }
    await expect.poll(() => sim.lastProcessedInput(id)).toBe(10);
    return { ...game, guest, sim, id };
  }

  it('keeps a dropped player idle, then restores the same entity on automatic reconnect', async () => {
    const { guest, sim, id } = await gameWithGuest();
    guest.room.reconnection.minUptime = 0;
    const welcomeAgain = nextWelcome(guest.room);
    const reconnected = new Promise<void>((resolve) => guest.room.onReconnect(() => resolve()));
    const guestSnapshots = snapshotsOf(guest.room);
    const keyframesBefore = guestSnapshots.stats.keyframes;
    // A drop, not a leave: the SDK starts reconnecting (so this promise does not settle yet).
    void guest.room.leave(false);

    await expect.poll(() => sim.isPlayerConnected(id)).toBe(false);
    expect(sim.hasPlayer(id)).toBe(true);
    const kept = sim.snapshot().entities[guest.welcome.entityId];
    expect(kept?.player).toMatchObject({ displayName: 'Guest', connected: false });

    await reconnected;
    const welcome = await welcomeAgain;
    expect(welcome).toMatchObject({ playerId: id, entityId: guest.welcome.entityId });
    expect(sim.isPlayerConnected(id)).toBe(true);
    expect(sim.playerEntity(id)).toBe(guest.welcome.entityId);
    // Walked right of a camera at yaw 1.25: the body turned to face that way (ADR 0053).
    expect(sim.snapshot().entities[guest.welcome.entityId]?.transform?.yaw).toBeCloseTo(
      1.25 - Math.PI / 2,
    );
    // The new connection starts from a keyframe and the full roster.
    await expect.poll(() => guestSnapshots.stats.keyframes).toBeGreaterThan(keyframesBefore);
    await expect
      .poll(() => guestSnapshots.at(-1)?.entities[guest.welcome.entityId]?.player)
      .toMatchObject({ displayName: 'Guest', connected: true });
    expect(guestSnapshots.at(-1)?.entities[guest.welcome.entityId]?.transform?.yaw).toBeCloseTo(
      1.25 - Math.PI / 2,
      2,
    );

    // Input numbering restarts after a reconnect.
    guest.room.send('INPUT', { type: 'INPUT', commands: [emptyInput(1, 0)] });
    await expect.poll(() => sim.lastProcessedInput(id)).toBe(1);
  });

  it('accepts a reconnection token from a new client (page reload) inside the window', async () => {
    const { guest, sim, id } = await gameWithGuest();
    guest.room.reconnection.enabled = false;
    const token = guest.room.reconnectionToken;
    await guest.room.leave(false);
    await expect.poll(() => sim.isPlayerConnected(id)).toBe(false);

    const fresh = new Client(base);
    const room = await fresh.reconnect(token);
    open.push(room);
    const welcome = await nextWelcome(room);
    expect(welcome).toMatchObject({ playerId: id, entityId: guest.welcome.entityId });
    expect(sim.isPlayerConnected(id)).toBe(true);
  });

  it('sends inventory changes only to their owner, and the full inventory on reload', async () => {
    const { room: hostRoom, guest, sim, id } = await gameWithGuest();
    const seen = (room: ClientRoom) => {
      const events: SimEvent[] = [];
      room.onMessage('EVENTS', (m: EventsMessage) => events.push(...m.events));
      return events;
    };
    const hostSaw = seen(hostRoom);
    const guestSaw = seen(guest.room);
    sim.giveItem(id, 'item.wood', 4);
    const isInventory = (e: SimEvent) => e.type === 'INVENTORY_CHANGED';
    await expect.poll(() => guestSaw.filter(isInventory).length).toBe(1);
    // The host keeps receiving its own snapshots and events, but never the guest's inventory.
    const hostTick = sim.tick;
    await expect.poll(() => sim.tick).toBeGreaterThan(hostTick + 2);
    expect(hostSaw.filter(isInventory)).toEqual([]);

    guest.room.reconnection.enabled = false;
    const token = guest.room.reconnectionToken;
    await guest.room.leave(false);
    await expect.poll(() => sim.isPlayerConnected(id)).toBe(false);
    const room = await new Client(base).reconnect(token);
    open.push(room);
    const reloadSaw = seen(room);
    await nextWelcome(room);
    await expect
      .poll(() => reloadSaw.find((e) => isInventory(e) && e.reason === 'SYNC'))
      .toMatchObject({ audience: id, inventory: sim.getInventory(id) });
  });

  it('shares one camp stash: a deposit reaches everyone, and a reload gets it whole (#38)', async () => {
    const { room: hostRoom, guest, sim, id } = await gameWithGuest();
    const seen = (room: ClientRoom) => {
      const events: SimEvent[] = [];
      room.onMessage('EVENTS', (m: EventsMessage) => events.push(...m.events));
      return events;
    };
    const hostSaw = seen(hostRoom);
    const guestSaw = seen(guest.room);
    // Stand the guest next to the stash, then deposit by intent like the client does.
    const at = sim.stash.position;
    sim.setPlayerMotion(id, { ...sim.getPlayerMotion(id)!, x: at.x + 1, z: at.z });
    sim.giveItem(id, 'item.wood', 5);
    const wood = sim.getInventory(id)!.slots[0]!.instanceId;
    guest.room.send('INTENT', {
      type: 'INTENT',
      requestId: 9,
      intent: { type: 'STASH_DEPOSIT', itemInstanceId: wood, count: 3 },
    });
    const isStash = (e: SimEvent) => e.type === 'STASH_CHANGED' && e.reason === 'DEPOSITED';
    await expect.poll(() => hostSaw.find(isStash)).toMatchObject({ entityId: sim.stash.id });
    await expect.poll(() => guestSaw.find(isStash)).toBeDefined();
    expect(sim.stash.count('item.wood')).toBe(3);
    expect(sim.getInventory(id)!.slots[0]!.count).toBe(2);

    guest.room.reconnection.enabled = false;
    const token = guest.room.reconnectionToken;
    await guest.room.leave(false);
    await expect.poll(() => sim.isPlayerConnected(id)).toBe(false);
    const room = await new Client(base).reconnect(token);
    open.push(room);
    const reloadSaw = seen(room);
    await nextWelcome(room);
    await expect
      .poll(() => reloadSaw.find((e) => e.type === 'STASH_CHANGED' && e.reason === 'SYNC'))
      .toMatchObject({ inventory: sim.stash.get() });
  });

  it('keeps equipment private, shows visible gear to all, and resyncs it on reload', async () => {
    const { room: hostRoom, guest, sim, id } = await gameWithGuest();
    const seen = (room: ClientRoom) => {
      const events: SimEvent[] = [];
      room.onMessage('EVENTS', (m: EventsMessage) => events.push(...m.events));
      return events;
    };
    const hostSaw = seen(hostRoom);
    const guestSaw = seen(guest.room);
    const hostSnapshots = snapshotsOf(hostRoom);
    sim.giveItem(id, 'item.torch', 1);
    const torch = sim.getInventory(id)!.slots[0]!.instanceId;
    guest.room.send('INTENT', {
      type: 'INTENT',
      requestId: 7,
      intent: { type: 'EQUIP', itemInstanceId: torch, slot: 'OFF_HAND' },
    });
    const isEquipment = (e: SimEvent) => e.type === 'EQUIPMENT_CHANGED';
    await expect
      .poll(() => guestSaw.find((e) => isEquipment(e) && e.reason === 'EQUIPPED'))
      .toMatchObject({ audience: id });
    // The host sees the torch in the guest's hand, but not the guest's equipment or stats.
    await expect
      .poll(() => hostSnapshots.at(-1)?.entities[guest.welcome.entityId]?.player?.equipment)
      .toEqual({ OFF_HAND: 'item.torch' });
    expect(hostSaw.filter(isEquipment)).toEqual([]);

    guest.room.reconnection.enabled = false;
    const token = guest.room.reconnectionToken;
    await guest.room.leave(false);
    await expect.poll(() => sim.isPlayerConnected(id)).toBe(false);
    const room = await new Client(base).reconnect(token);
    open.push(room);
    const reloadSaw = seen(room);
    await nextWelcome(room);
    await expect
      .poll(() => reloadSaw.find((e) => isEquipment(e) && e.reason === 'SYNC'))
      .toMatchObject({
        audience: id,
        equipment: sim.getEquipment(id),
        stats: sim.getStats(id),
      });
  });

  it('sends XP privately, level-ups to everyone, and the XP sync on reconnect (#43)', async () => {
    const { room: hostRoom, guest, id, sim } = await gameWithGuest();
    const seen = (room: ClientRoom) => {
      const events: SimEvent[] = [];
      room.onMessage('EVENTS', (m: EventsMessage) => events.push(...m.events));
      return events;
    };
    const hostSaw = seen(hostRoom);
    const guestSaw = seen(guest.room);
    sim.awardRecruitment(id, 'LEGENDARY'); // 350 XP: level 1 → 4
    await expect
      .poll(() => guestSaw.find((e) => e.type === 'XP_CHANGED' && e.source !== 'SYNC'))
      .toMatchObject({ audience: id, source: 'RECRUITMENT', levelsGained: 3 });
    await expect
      .poll(() => hostSaw.find((e) => e.type === 'PLAYER_LEVELED_UP'))
      .toMatchObject({ playerId: id, level: 4 });
    // The guest's private XP never reaches the host.
    expect(hostSaw.filter((e) => e.type === 'XP_CHANGED' && e.audience === id)).toEqual([]);

    guest.room.reconnection.enabled = false;
    const token = guest.room.reconnectionToken;
    await guest.room.leave(false);
    await expect.poll(() => sim.isPlayerConnected(id)).toBe(false);
    const room = await new Client(base).reconnect(token);
    open.push(room);
    const reloadSaw = seen(room);
    await nextWelcome(room);
    await expect
      .poll(() => reloadSaw.find((e) => e.type === 'XP_CHANGED' && e.source === 'SYNC'))
      .toMatchObject({ audience: id, progression: sim.getProgression(id) });
  });

  it('sends the party privately on reconnect (#64)', async () => {
    const { room: hostRoom, guest, id, sim } = await gameWithGuest();
    const seen = (room: ClientRoom) => {
      const events: SimEvent[] = [];
      room.onMessage('EVENTS', (m: EventsMessage) => events.push(...m.events));
      return events;
    };
    const hostSaw = seen(hostRoom);
    guest.room.reconnection.enabled = false;
    const token = guest.room.reconnectionToken;
    await guest.room.leave(false);
    await expect.poll(() => sim.isPlayerConnected(id)).toBe(false);
    const room = await new Client(base).reconnect(token);
    open.push(room);
    const reloadSaw = seen(room);
    await nextWelcome(room);
    await expect
      .poll(() => reloadSaw.find((e) => e.type === 'PARTY_CHANGED'))
      .toMatchObject({
        audience: id,
        reason: 'SYNC',
        party: { owner: id, version: 1, members: [] },
      });
    expect(hostSaw.filter((e) => e.type === 'PARTY_CHANGED' && e.audience === id)).toEqual([]);
  });

  it("keeps the dropped player's seat, so the room stays full", async () => {
    const { code, guest, id, sim } = await gameWithGuest();
    for (let i = 2; i < MAX_PLAYERS; i++) {
      const res = await joinCode(code, `P${i}`);
      await connect((res.json as JoinGameResponse).reservation);
    }
    guest.room.reconnection.enabled = false;
    await guest.room.leave(false);
    await expect.poll(() => sim.isPlayerConnected(id)).toBe(false);
    expectError(await joinCode(code, 'Eleventh'), 409, 'ROOM_FULL');
  });

  it('removes the player once the window runs out, and refuses the token', async () => {
    GameRoom.reconnectWindowMs = 300;
    const { guest, sim, id, room: hostRoom } = await gameWithGuest();
    guest.room.reconnection.enabled = false;
    const token = guest.room.reconnectionToken;
    // The other players see the entity disappear.
    const left = new Promise<SnapshotMessage>((resolve) =>
      snapshotsOf(hostRoom, (m) => {
        if (!(guest.welcome.entityId in m.entities)) resolve(m);
      }),
    );
    await guest.room.leave(false);
    await expect.poll(() => sim.isPlayerConnected(id)).toBe(false);
    await expect.poll(() => sim.hasPlayer(id), { timeout: 3000 }).toBe(false);
    await left;
    await expect(new Client(base).reconnect(token)).rejects.toThrow();
  });
});

describe('lobby', () => {
  /** Collects LOBBY messages; `latest()` is the newest state. */
  function lobbyOf(room: ClientRoom) {
    const states: LobbyState[] = [];
    room.onMessage('LOBBY', (m: LobbyMessage) => states.push(m.lobby));
    return { states, latest: () => states.at(-1) };
  }

  it('syncs players, ready state, host settings and the start to everyone', async () => {
    const { code, room: hostRoom, welcome: hostWelcome } = await host('Hosty');
    const hostView = lobbyOf(hostRoom);
    const res = await joinCode(code, 'Guesty');
    const guestRoom = await client.consumeSeatReservation(
      (res.json as JoinGameResponse).reservation as never,
    );
    open.push(guestRoom);
    const guestView = lobbyOf(guestRoom);
    const guestEvents: SimEvent[] = [];
    guestRoom.onMessage('EVENTS', (m: EventsMessage) => guestEvents.push(...m.events));

    await expect.poll(() => guestView.latest()?.players.length).toBe(2);
    expect(guestView.latest()).toMatchObject({
      phase: 'LOBBY',
      settings: DEFAULT_LOBBY_SETTINGS,
      acceptingPlayers: true,
      players: [
        { playerId: hostWelcome.playerId, displayName: 'Hosty', host: true, ready: false },
        { displayName: 'Guesty', host: false, ready: false, connected: true },
      ],
    });

    // Only the host changes settings; everyone sees the change.
    const refused = intent(guestRoom, {
      type: 'UPDATE_LOBBY_SETTINGS',
      settings: { difficulty: 'HARD' },
    });
    expect(await resultOf(guestRoom, refused)).toMatchObject({ ok: false, reason: 'NOT_HOST' });
    const changed = intent(hostRoom, {
      type: 'UPDATE_LOBBY_SETTINGS',
      settings: {
        sessionLength: 'SHORT',
        difficulty: 'HARD',
        lateJoin: false,
        hollowmanListens: false,
      },
    });
    expect(await resultOf(hostRoom, changed)).toMatchObject({ ok: true });
    await expect
      .poll(() => guestView.latest()?.settings)
      .toEqual({
        sessionLength: 'SHORT',
        difficulty: 'HARD',
        lateJoin: false,
        hollowmanListens: false,
      });

    // Starting needs one ready player; the guest readying is enough.
    const early = intent(hostRoom, { type: 'START_GAME' });
    expect(await resultOf(hostRoom, early)).toMatchObject({
      ok: false,
      reason: 'NO_PLAYERS_READY',
    });
    intent(guestRoom, { type: 'SET_READY', ready: true });
    await expect.poll(() => hostView.latest()?.players[1]?.ready).toBe(true);
    const notHost = intent(guestRoom, { type: 'START_GAME' });
    expect(await resultOf(guestRoom, notHost)).toMatchObject({ ok: false, reason: 'NOT_HOST' });
    const start = intent(hostRoom, { type: 'START_GAME' });
    expect(await resultOf(hostRoom, start)).toMatchObject({ ok: true });
    await expect.poll(() => hostView.latest()?.phase).toBe('IN_GAME');
    await expect.poll(() => guestView.latest()?.phase).toBe('IN_GAME');
    expect(guestView.latest()?.acceptingPlayers).toBe(false); // late join was turned off
    await expect.poll(() => serverRoom(code).game.tick).toBeGreaterThan(0);
    // The day/night clock runs at the chosen session length, and everyone learns it (#29).
    expect(serverRoom(code).game.phaseClock).toMatchObject({ phase: 'DAY', day: 1, days: 6 });
    await expect
      .poll(() => guestEvents.filter((e) => e.type === 'PHASE_SYNC').at(-1))
      .toMatchObject({ phase: 'DAY', day: 1, startedAtMs: 0, endsAtMs: 300_000, days: 6 });

    // Late join is closed: the join endpoint says so.
    expectError(await joinCode(code, 'Late'), 409, 'LATE_JOIN_CLOSED');
  });

  it('lets players join a started game while late join is open', async () => {
    const { code, room } = await host();
    await startGame(code, room);
    const res = await joinCode(code, 'Late');
    expect(res.status).toBe(200);
    const late = await client.consumeSeatReservation(
      (res.json as JoinGameResponse).reservation as never,
    );
    open.push(late);
    const view = lobbyOf(late);
    await expect.poll(() => view.latest()?.phase).toBe('IN_GAME');
    expect(view.latest()?.players.map((p) => p.displayName)).toContain('Late');
  });

  it('passes the host on when the host leaves', async () => {
    const { code, room: hostRoom } = await host('First');
    const res = await joinCode(code, 'Second');
    const second = await connect((res.json as JoinGameResponse).reservation);
    const view = lobbyOf(second.room);
    await hostRoom.leave(true);
    await expect
      .poll(() => view.latest()?.players.map((p) => [p.displayName, p.host]))
      .toEqual([['Second', true]]);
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

  it('sends a keyframe on join, then deltas every tick, with the input ack', async () => {
    const { code, room, welcome } = await host();
    const snapshots = snapshotsOf(room);
    await startGame(code, room);
    await expect.poll(() => snapshots.length).toBeGreaterThan(3);
    const first = snapshots[0] as SnapshotMessage;
    expect(first.baseTick).toBeNull();
    // Identity comes from the roster, which arrives before the first snapshot.
    expect(first.entities[welcome.entityId]?.player).toMatchObject({
      playerId: welcome.playerId,
      displayName: 'Host',
      appearance: DEFAULT_APPEARANCE,
    });
    const ticks = snapshots.map((s) => s.tick);
    expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
    // Acknowledged snapshots are the baseline for the next ones: deltas, and small.
    await expect.poll(() => snapshots.stats.deltas).toBeGreaterThan(3);
    expect(snapshots.stats.keyframes).toBeGreaterThanOrEqual(1);
    expect(Math.max(...snapshots.stats.bytes.slice(-3))).toBeLessThan(64);

    // Resent batches overlap; the sim applies each seq once, and acks the latest.
    room.send('INPUT', { type: 'INPUT', commands: [forward(1), forward(2)] });
    room.send('INPUT', { type: 'INPUT', commands: [forward(2), forward(3)], ackTick: -5 });
    await expect.poll(() => snapshots.at(-1)?.ack).toBe(3);
    const z = snapshots.at(-1)?.entities[welcome.entityId]?.transform?.z ?? 0;
    const startZ = first.entities[welcome.entityId]?.transform?.z ?? 0;
    expect(z).toBeLessThan(startZ); // yaw 0 faces -Z
  });

  it("sends the player's exact motion on join and when asked (RESYNC), not otherwise", async () => {
    const { code, room, welcome } = await host();
    const snapshots = snapshotsOf(room);
    await startGame(code, room);
    room.send('INPUT', { type: 'INPUT', commands: [forward(1), forward(2), forward(3)] });
    await expect.poll(() => snapshots.at(-1)?.ack).toBe(3);
    const first = snapshots[0]!;
    const rounded = first.entities[welcome.entityId]!.transform!;
    expect(first.motion).toBeDefined();
    // With the combat and stamina bookkeeping prediction cannot follow (ADR 0031).
    expect(first.motion).toMatchObject({
      combat: { action: 'NONE', elapsed: 0, duration: 0 },
      exhausted: false,
    });
    expect(Math.abs(first.motion!.x - rounded.x)).toBeLessThanOrEqual(0.5 / 512);
    expect(snapshots.slice(1).filter((m) => m.motion)).toEqual([]);
    // Asked twice in the same tick: one MOTION, matching the sim exactly, no sooner than a
    // second after the last one (MOTION_MIN_INTERVAL_TICKS).
    const before = snapshots.length;
    room.send('RESYNC', { type: 'RESYNC' });
    room.send('RESYNC', { type: 'RESYNC' });
    const answers = () => snapshots.slice(before).filter((m) => m.motion);
    await expect.poll(() => answers().length, { timeout: 5_000 }).toBe(1);
    const answered = answers()[0]!;
    expect(answered.tick - first.tick).toBeGreaterThanOrEqual(MOTION_MIN_INTERVAL_TICKS);
    const game = serverRoom(code).game;
    expect(game.lastProcessedInput(welcome.playerId)).toBe(3);
    expect(answered.motion!.z).not.toBe(answered.entities[welcome.entityId]!.transform!.z);
    // Asked again at once: answered a second after the previous MOTION, not with the next tick.
    room.send('RESYNC', { type: 'RESYNC' });
    await expect.poll(() => answers().length, { timeout: 5_000 }).toBe(2);
    expect(answers()[1]!.tick - answered.tick).toBeGreaterThanOrEqual(MOTION_MIN_INTERVAL_TICKS);
    expect(answers()[1]!.tick - answered.tick).toBeLessThanOrEqual(MOTION_MIN_INTERVAL_TICKS + 2);
  });

  it('sends roster changes, not every tick', async () => {
    const { code, room, welcome } = await host();
    const rosters: RosterMessage[] = [];
    room.onMessage('ROSTER', (m: RosterMessage) => rosters.push(m));
    await startGame(code, room);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(rosters).toEqual([]); // nobody changed
    const guest = await joinCode(code, 'Late');
    await connect((guest.json as JoinGameResponse).reservation);
    await expect
      .poll(() => rosters.flatMap((r) => r.entries.map((e) => e.displayName)))
      .toEqual(['Late']);
    expect(rosters.every((r) => !r.full)).toBe(true);
    expect(welcome.entityId).toBeGreaterThan(0);
  });

  it('ignores malformed input', async () => {
    const { code, room, welcome } = await host();
    await startGame(code, room);
    room.send('INPUT', {
      type: 'INPUT',
      commands: [{ seq: 'x' }, null, { ...forward(1), moveY: NaN }],
    });
    room.send('INPUT', 'garbage');
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(serverRoom(code).game.lastProcessedInput(welcome.playerId)).toBe(0);
  });

  it("changes a player's look in the lobby, but not after the start", async () => {
    const { code, room, welcome } = await host();
    const sim = serverRoom(code).game;
    const lookOf = () => sim.snapshot().entities[welcome.entityId]?.player?.appearance;
    const teen = { ...DEFAULT_APPEARANCE, ageBand: 'TEEN' as const, skinTone: '#123456' };
    const id = intent(room, { type: 'SET_APPEARANCE', appearance: teen });
    expect(await resultOf(room, id)).toMatchObject({ ok: true });
    expect(lookOf()).toMatchObject({ ageBand: 'TEEN', skinTone: '#123456' });

    await startGame(code, room);
    const late = intent(room, { type: 'SET_APPEARANCE', appearance: DEFAULT_APPEARANCE });
    expect(await resultOf(room, late)).toMatchObject({ ok: false, reason: 'ALREADY_STARTED' });
    expect(lookOf()?.ageBand).toBe('TEEN');
  });

  it('routes in-game inventory intents to the sim, which decides the outcome', async () => {
    const { code, room } = await host();
    // Before the game starts there is no sim inventory to act on.
    const early = intent(room, { type: 'USE_ITEM', itemInstanceId: 1 });
    expect(await resultOf(room, early)).toMatchObject({ ok: false, reason: 'UNSUPPORTED_INTENT' });

    await startGame(code, room);
    const sim = serverRoom(code).game;
    const playerId = room.sessionId;
    sim.giveItem(playerId, 'item.wood', 5);
    const stack = sim.getInventory(playerId)!.slots[0]!;
    const changed = new Promise<EventsMessage>((resolve) =>
      room.onMessage('EVENTS', (m: EventsMessage) => {
        if (m.events.some((e) => e.type === 'INVENTORY_CHANGED' && e.reason === 'MOVED')) {
          resolve(m);
        }
      }),
    );
    const move = intent(room, { type: 'MOVE_ITEM', itemInstanceId: stack.instanceId, toSlot: 2 });
    expect(await resultOf(room, move)).toMatchObject({ ok: true });
    expect(sim.getInventory(playerId)!.slots[2]).toEqual(stack);
    await changed;

    const bad = intent(room, { type: 'DROP_ITEM', itemInstanceId: stack.instanceId, count: 9 });
    expect(await resultOf(room, bad)).toMatchObject({ ok: false, reason: 'INVALID_COUNT' });
  });

  it('answers every intent so clients never hang', async () => {
    const { room } = await host();
    const result = new Promise<IntentResultMessage>((resolve) =>
      room.onMessage('INTENT_RESULT', (msg: IntentResultMessage) => resolve(msg)),
    );
    room.send('INTENT', {
      type: 'INTENT',
      requestId: 7,
      intent: { type: 'CRAFT', recipeId: 'recipe.none', count: 1 },
    });
    expect(await result).toMatchObject({ requestId: 7, ok: false, reason: 'UNSUPPORTED_INTENT' });
  });

  it('answers intents whose type is a prototype key, in game too', async () => {
    const { code, room } = await host();
    await startGame(code, room);
    for (const type of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const id = intent(room, { type } as unknown as Intent);
      expect(await resultOf(room, id)).toMatchObject({ ok: false, reason: 'UNSUPPORTED_INTENT' });
    }
  });
});

describe('chat and pings (#87)', () => {
  const realClock = GameRoom.commsClock;
  let now = 0;
  beforeAll(() => {
    GameRoom.commsClock = () => now;
  });
  afterAll(() => {
    GameRoom.commsClock = realClock;
  });

  /** Every comms event a room receives, in order. */
  function commsEvents(room: ClientRoom): SimEvent[] {
    const seen: SimEvent[] = [];
    room.onMessage('EVENTS', (m: EventsMessage) => {
      for (const e of m.events) {
        if (['CHAT_MESSAGE', 'PING_PLACED', 'PING_REMOVED', 'PING_SYNC'].includes(e.type)) {
          seen.push(e);
        }
      }
    });
    return seen;
  }

  it('relays sanitized chat to everyone in the lobby, and rate limits it', async () => {
    now = 0;
    const { code, room: a } = await host('Ana');
    const b = await connect(((await joinCode(code, 'Bo')).json as JoinGameResponse).reservation);
    const heard = commsEvents(b.room);
    const said = intent(a, { type: 'CHAT', text: ' <b>stay</b>\u202E in\u0000 the light ' });
    expect(await resultOf(a, said)).toMatchObject({ ok: true });
    await expect.poll(() => heard.length).toBe(1);
    expect(heard[0]).toMatchObject({
      type: 'CHAT_MESSAGE',
      displayName: 'Ana',
      text: '<b>stay</b> in the light',
    });

    const empty = intent(a, { type: 'CHAT', text: '\u200b ' });
    expect(await resultOf(a, empty)).toMatchObject({ ok: false, reason: 'EMPTY_MESSAGE' });
    // The burst is 4 messages; the first was spent above.
    for (const text of ['two', 'three', 'four']) {
      expect(await resultOf(a, intent(a, { type: 'CHAT', text }))).toMatchObject({ ok: true });
    }
    const spam = intent(a, { type: 'CHAT', text: 'five' });
    expect(await resultOf(a, spam)).toMatchObject({ ok: false, reason: 'RATE_LIMITED' });
    now += 2000;
    expect(await resultOf(a, intent(a, { type: 'CHAT', text: 'five' }))).toMatchObject({
      ok: true,
    });
    await expect.poll(() => heard.length).toBe(5);
  });

  it('places validated pings in game only, and syncs live ones to a late joiner', async () => {
    now = 10_000;
    const { code, room: a, welcome } = await host('Ana');
    const lobbyPing = intent(a, { type: 'PING', x: 0, y: 0, z: 0 });
    expect(await resultOf(a, lobbyPing)).toMatchObject({ ok: false, reason: 'NOT_IN_GAME' });
    await startGame(code, a);
    const at = serverRoom(code).game.getPlayerMotion(welcome.playerId)!;
    const far = intent(a, { type: 'PING', x: at.x + 500, y: at.y, z: at.z });
    expect(await resultOf(a, far)).toMatchObject({ ok: false, reason: 'OUT_OF_RANGE' });
    const bad = intent(a, { type: 'PING', x: at.x, y: at.y, z: at.z, pingType: 'ping-type.x' });
    expect(await resultOf(a, bad)).toMatchObject({ ok: false, reason: 'UNKNOWN_PING_TYPE' });
    const seen = commsEvents(a);
    const ok = intent(a, {
      type: 'PING',
      x: at.x + 5,
      y: at.y,
      z: at.z,
      pingType: 'ping-type.danger',
    });
    expect(await resultOf(a, ok)).toMatchObject({ ok: true });
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0]).toMatchObject({ type: 'PING_PLACED', ping: { pingType: 'ping-type.danger' } });

    now += 1000;
    // A late joiner hears every live ping at once, with the time it has left.
    const late = await joinCode(code, 'Late');
    const c = await client.consumeSeatReservation(
      (late.json as JoinGameResponse).reservation as never,
    );
    open.push(c);
    const synced = commsEvents(c);
    await expect
      .poll(() => synced.find((e) => e.type === 'PING_SYNC'))
      .toMatchObject({
        pings: [{ pingType: 'ping-type.danger', remainingMs: 19_000 }],
      });
  });

  it("removes a leaving player's pings for everyone", async () => {
    now = 50_000;
    const { code, room: a, welcome } = await host('Ana');
    const b = await connect(((await joinCode(code, 'Bo')).json as JoinGameResponse).reservation);
    await startGame(code, a);
    const at = serverRoom(code).game.getPlayerMotion(welcome.playerId)!;
    const placed = intent(a, { type: 'PING', x: at.x, y: at.y, z: at.z + 3 });
    expect(await resultOf(a, placed)).toMatchObject({ ok: true });
    const heard = commsEvents(b.room);
    await a.leave(true);
    await expect
      .poll(() => heard.find((e) => e.type === 'PING_REMOVED'))
      .toMatchObject({
        reason: 'PLAYER_LEFT',
      });
  });
});

describe('the Hollowman in chat (#230)', () => {
  const realClock = GameRoom.commsClock;
  const realVoice = GameRoom.voiceFor;
  const realArc = GameRoom.infiltratorArcId;
  let now = 0;
  beforeAll(() => {
    GameRoom.commsClock = () => now;
    // The rehearsal arc (wakes when someone reacts) and the API stand-in: no network.
    GameRoom.infiltratorArcId = 'infiltrator-arc.rehearsal';
    GameRoom.voiceFor = voiceFactory({ ...loadConfig({}).hollowman, voice: 'MOCK' });
  });
  afterAll(() => {
    GameRoom.commsClock = realClock;
    GameRoom.voiceFor = realVoice;
    GameRoom.infiltratorArcId = realArc;
  });

  function chatOf(room: ClientRoom) {
    const seen: Extract<SimEvent, { type: 'CHAT_MESSAGE' }>[] = [];
    room.onMessage('EVENTS', (m: EventsMessage) => {
      for (const e of m.events) if (e.type === 'CHAT_MESSAGE') seen.push(e);
    });
    return seen;
  }

  async function game(listens: boolean) {
    now = 100_000;
    const { code, room: a } = await host('Ana');
    const b = await connect(((await joinCode(code, 'Bo')).json as JoinGameResponse).reservation);
    if (!listens) {
      const off = intent(a, {
        type: 'UPDATE_LOBBY_SETTINGS',
        settings: { hollowmanListens: false },
      });
      expect(await resultOf(a, off)).toMatchObject({ ok: true });
    }
    // Lobby chat is never gathered for him, even with a reaction in it.
    expect(await resultOf(a, intent(a, { type: 'CHAT', text: 'who are you?' }))).toMatchObject({
      ok: true,
    });
    await startGame(code, a);
    return { code, a, b: b.room, heard: chatOf(b.room) };
  }

  it('joins in game as an ordinary-looking player once someone reacts, and answers', async () => {
    const { code, a, heard } = await game(true);
    const room = serverRoom(code);
    expect(room.hollowman?.state()).toMatchObject({
      enabled: true,
      stage: 'DORMANT',
      reactions: 0,
    });
    now += 3000;
    expect(await resultOf(a, intent(a, { type: 'CHAT', text: 'who are you??' }))).toMatchObject({
      ok: true,
    });
    const players = new Set(room.lobbyState.players.map((p) => p.playerId));
    await expect
      .poll(() => heard.filter((e) => !players.has(e.playerId)).length, { timeout: 5000 })
      .toBeGreaterThan(0);
    const his = heard.find((e) => !players.has(e.playerId))!;
    expect(his.playerId).toMatch(/^[A-Za-z0-9_-]{9}$/);
    expect(his.style).toBeUndefined();
    const mine = heard.find((e) => e.playerId === players.values().next().value)!;
    expect(Object.keys(his).sort()).toEqual(Object.keys(mine).sort());
    expect(room.hollowman?.state().stage).toBe('LURKER');
  });

  it('never appears with "The Hollowman listens" off', async () => {
    const { code, a, heard } = await game(false);
    const room = serverRoom(code);
    for (let i = 0; i < 4; i++) {
      now += 3000;
      await resultOf(a, intent(a, { type: 'CHAT', text: `who are you ${i}` }));
      await new Promise((r) => setTimeout(r, 150));
    }
    const players = new Set(room.lobbyState.players.map((p) => p.playerId));
    expect(heard.length).toBe(4);
    expect(heard.every((e) => players.has(e.playerId))).toBe(true);
    expect(room.hollowman?.state()).toMatchObject({ enabled: false, totalLines: 0 });
  });
});

describe('developer console (#30)', () => {
  /** The room's sim's phase (the sim is the room's own; read here only). */
  const phaseOf = (code: string) =>
    (serverRoom(code) as unknown as { sim: { phase: string } | null }).sim?.phase;
  afterAll(() => {
    GameRoom.devMode = false;
  });

  it('refuses console commands unless the server is in dev mode', async () => {
    GameRoom.devMode = false;
    const { code, room } = await host();
    await startGame(code, room);
    const id = intent(room, { type: 'DEV_COMMAND', name: 'phase', args: ['set', 'NIGHT'] });
    expect(await resultOf(room, id)).toMatchObject({ ok: false, reason: 'DEV_MODE_OFF' });
    expect(phaseOf(code)).toBe('DAY');
  });

  it('in dev mode runs a command and answers the player who typed it', async () => {
    GameRoom.devMode = true;
    const { code, room } = await host();
    await startGame(code, room);
    const output = new Promise<SimEvent>((resolve) =>
      room.onMessage('EVENTS', (m: EventsMessage) => {
        const out = m.events.find((e) => e.type === 'DEV_OUTPUT');
        if (out) resolve(out);
      }),
    );
    const id = intent(room, { type: 'DEV_COMMAND', name: 'phase', args: ['set', 'NIGHT'] });
    expect(await resultOf(room, id)).toMatchObject({ ok: true });
    expect(phaseOf(code)).toBe('NIGHT');
    expect(await output).toMatchObject({
      command: 'phase set NIGHT',
      ok: true,
      text: 'phase NIGHT',
    });
  });
});
