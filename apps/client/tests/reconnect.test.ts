import {
  DEFAULT_APPEARANCE,
  PROTOCOL_VERSION,
  RosterTracker,
  SnapshotStream,
  TICK_MS,
  emptyInput,
  encodeMotion,
  wireFrame,
  type EntityState,
  type InputCommand,
  type SnapshotMessage,
  type WelcomeMessage,
  type WorldSnapshot,
} from '@fch/protocol';
import { MatchMakeError } from '@colyseus/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ColyseusTransport, type ColyseusClientLike } from '../src/net/colyseus-transport';
import { parseGameLaunch } from '../src/net/create-transport';
import { Emitter } from '../src/net/emitter';
import { GameSession } from '../src/net/game-session';
import {
  RESUME_STORAGE_KEY,
  clearResumeTicket,
  loadResumeTicket,
  saveResumeTicket,
} from '../src/net/resume-ticket';
import type { ConnectionChange, GameTransport, TransportError } from '../src/net/transport';
import { clientWorldVersion } from '../src/world-version';
import { gameStore, resetGameState } from '../src/state/game-store';

class MemoryStorage {
  readonly map = new Map<string, string>();
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => void this.map.set(k, v);
  removeItem = (k: string) => void this.map.delete(k);
}

const WELCOME: WelcomeMessage = {
  type: 'WELCOME',
  protocolVersion: PROTOCOL_VERSION,
  playerId: 'me',
  entityId: 1,
  mode: 'MULTIPLAYER',
  code: 'ABCDEF',
  seed: 's',
  tick: 0,
  ...clientWorldVersion(),
};

/** Just enough of a Colyseus SDK room: signals the test fires by hand. */
class FakeRoom {
  reconnectionToken = 'ABCDEF:token-1';
  reconnection = {
    isReconnecting: false,
    minUptime: 5000,
    maxRetries: 15,
    delay: 100,
    minDelay: 100,
    maxDelay: 5000,
  };
  connection = { isOpen: true };
  sent: [string, unknown][] = [];
  left: boolean[] = [];
  private readonly messages = new Map<string, (m: unknown) => void>();
  private readonly leaves: (() => void)[] = [];
  private readonly drops: (() => void)[] = [];
  private readonly reconnects: (() => void)[] = [];
  onMessage(type: string, handler: (m: unknown) => void) {
    this.messages.set(type, handler);
    return () => this.messages.delete(type);
  }
  onLeave(h: () => void) {
    this.leaves.push(h);
  }
  onDrop(h: () => void) {
    this.drops.push(h);
  }
  onReconnect(h: () => void) {
    this.reconnects.push(h);
  }
  send(type: string, message: unknown) {
    this.sent.push([type, message]);
  }
  async leave(consented = true) {
    this.left.push(consented);
    this.fireLeave();
    return 4000;
  }
  deliver(type: string, message: unknown) {
    this.messages.get(type)?.(message);
  }
  fireDrop() {
    this.connection.isOpen = false;
    this.reconnection.isReconnecting = true;
    for (const h of this.drops) h();
  }
  fireReconnect(token: string) {
    this.connection.isOpen = true;
    this.reconnection.isReconnecting = false;
    for (const h of this.reconnects) h();
    this.reconnectionToken = token; // the SDK updates it after onReconnect
  }
  fireLeave() {
    for (const h of this.leaves.splice(0)) h();
  }
}

function transportWith(
  room: FakeRoom,
  request: ConstructorParameters<typeof ColyseusTransport>[0]['request'] = {
    host: false,
    code: 'ABCDEF',
  },
  reconnect: ColyseusClientLike['reconnect'] = async () => room as never,
) {
  const client: ColyseusClientLike = {
    consumeSeatReservation: (async () => room) as never,
    reconnect: reconnect as never,
  };
  const fetchMock = vi.fn(async () =>
    Response.json({ code: 'ABCDEF', reservation: { name: 'game', roomId: 'ABCDEF' } }),
  );
  return new ColyseusTransport({
    serverUrl: 'http://localhost:2567',
    displayName: 'Me',
    request,
    reconnectWindowMs: 1_000,
    fetch: fetchMock as unknown as typeof fetch,
    client,
  });
}

async function connected(room: FakeRoom, transport: ColyseusTransport) {
  const welcome = transport.connect();
  await vi.waitFor(() => expect(room.reconnection.minUptime).toBe(0));
  room.deliver('WELCOME', WELCOME);
  return welcome;
}

let storage: MemoryStorage;
beforeEach(() => {
  storage = new MemoryStorage();
  vi.stubGlobal('sessionStorage', storage);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  resetGameState();
});

describe('resume ticket', () => {
  it('round-trips through sessionStorage and tolerates junk', () => {
    expect(loadResumeTicket()).toBeNull();
    saveResumeTicket({ token: 'R:t', code: 'ABCDEF' });
    expect(loadResumeTicket()).toEqual({ token: 'R:t', code: 'ABCDEF' });
    storage.setItem(RESUME_STORAGE_KEY, '{not json');
    expect(loadResumeTicket()).toBeNull();
    storage.setItem(RESUME_STORAGE_KEY, '{"token":1}');
    expect(loadResumeTicket()).toBeNull();
    clearResumeTicket();
    expect(storage.map.size).toBe(0);
    // No storage at all (Node, blocked): every call is a no-op.
    expect(loadResumeTicket(null)).toBeNull();
    expect(() => saveResumeTicket({ token: 'a', code: 'b' }, null)).not.toThrow();
  });

  it('is a GAME launch param', () => {
    const resume = { token: 'R:t', code: 'ABCDEF' };
    expect(parseGameLaunch({ mode: 'MULTIPLAYER', resume })).toEqual({
      mode: 'MULTIPLAYER',
      resume,
    });
    expect(parseGameLaunch({ mode: 'MULTIPLAYER', resume: { token: 1 } })).toEqual({
      mode: 'MULTIPLAYER',
      host: true,
    });
  });
});

describe('ColyseusTransport snapshots', () => {
  function world(tick: number, x: number): WorldSnapshot {
    return {
      tick,
      timeMs: tick * TICK_MS,
      phase: 'DAY',
      entities: {
        1: {
          kind: 'PLAYER',
          transform: { x, y: 0, z: 0, yaw: 0 },
          velocity: { x: 0, y: 0, z: 0 },
          player: {
            playerId: 'me',
            displayName: 'Me',
            appearance: DEFAULT_APPEARANCE,
            pitch: 0,
            grounded: true,
            movement: 'IDLE',
            connected: true,
            stamina: 100,
          },
        },
      },
    };
  }

  it('decodes binary snapshots with the roster, and acknowledges each tick once', async () => {
    vi.useFakeTimers();
    const room = new FakeRoom();
    const transport = transportWith(room);
    const got: SnapshotMessage[] = [];
    transport.onSnapshot((m) => got.push(m));
    const welcome = transport.connect();
    await vi.waitFor(() => expect(room.reconnection.minUptime).toBe(0));
    room.deliver('WELCOME', WELCOME);
    await welcome;
    const stream = new SnapshotStream({ viewer: 1 });
    const roster = new RosterTracker();
    const send = (tick: number, x: number) => {
      const w = world(tick, x);
      const diff = roster.update(w);
      if (diff) room.deliver('ROSTER', diff);
      room.deliver('SNAPSHOT', stream.encode(wireFrame(w), tick));
    };
    send(1, 0);
    expect(got.at(-1)?.entities[1]?.player).toMatchObject({ playerId: 'me', displayName: 'Me' });
    // The ack rides on the next input...
    transport.sendInput([emptyInput(1, 1)]);
    expect(room.sent.at(-1)).toEqual(['INPUT', expect.objectContaining({ ackTick: 1 })]);
    stream.ack(1);
    // ...or goes on its own a tick later, once, for the newest of a burst.
    send(2, 1);
    send(3, 2);
    expect(got.map((m) => m.tick)).toEqual([1, 2, 3]);
    expect(got.at(-1)?.entities[1]?.transform?.x).toBe(2);
    vi.advanceTimersByTime(TICK_MS);
    expect(room.sent.filter(([type]) => type === 'ACK')).toEqual([
      ['ACK', { type: 'ACK', tick: 3 }],
    ]);
    transport.disconnect();
  });
});

describe('ColyseusTransport exact motion and versions', () => {
  function world(tick: number, x: number): WorldSnapshot {
    return {
      tick,
      timeMs: tick * TICK_MS,
      phase: 'DAY',
      entities: {
        1: {
          kind: 'PLAYER',
          transform: { x, y: 0, z: 0, yaw: 0 },
          velocity: { x: 0, y: 0, z: 0 },
          player: {
            playerId: 'me',
            displayName: 'Me',
            appearance: DEFAULT_APPEARANCE,
            pitch: 0,
            grounded: true,
            movement: 'IDLE',
            connected: true,
            stamina: 100,
          },
        },
      },
    };
  }
  const motion = (x: number) => ({
    x,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    stamina: 100,
  });

  it('attaches an exact MOTION to the snapshot of its tick, and sends RESYNC on request', async () => {
    const room = new FakeRoom();
    const transport = transportWith(room);
    const got: SnapshotMessage[] = [];
    transport.onSnapshot((m) => got.push(m));
    await connected(room, transport);
    const stream = new SnapshotStream({ viewer: 1 });
    const roster = new RosterTracker();
    room.deliver('ROSTER', roster.update(world(1, 0.123456789)));
    room.deliver('MOTION', encodeMotion(1, motion(0.123456789)));
    room.deliver('SNAPSHOT', stream.encode(wireFrame(world(1, 0.123456789)), 0));
    room.deliver('SNAPSHOT', stream.encode(wireFrame(world(2, 0.2)), 0));
    expect(got[0]?.motion?.x).toBe(0.123456789); // exact, not rounded to 1/512 m
    expect(got[0]?.entities[1]?.transform?.x).not.toBe(0.123456789);
    expect(got[1]?.motion).toBeUndefined(); // only for its own tick
    transport.requestResync();
    expect(room.sent.filter(([type]) => type === 'RESYNC')).toEqual([
      ['RESYNC', { type: 'RESYNC' }],
    ]);
    transport.disconnect();
  });

  it('ends the game once with VERSION_MISMATCH when snapshots use another wire format', async () => {
    const room = new FakeRoom();
    const transport = transportWith(room);
    const drops: TransportError[] = [];
    transport.onDisconnect((e) => drops.push(e));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await connected(room, transport);
    const stream = new SnapshotStream({ viewer: 1 });
    for (let tick = 1; tick <= 20; tick++) {
      const bytes = stream.encode(wireFrame(world(tick, 0)), 0)!;
      bytes[0] = (bytes[0]! + 1) & 0xff; // a different version byte
      room.deliver('SNAPSHOT', bytes);
    }
    expect(drops.map((e) => e.code)).toEqual(['VERSION_MISMATCH']);
    expect(room.left).toEqual([true]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('ColyseusTransport world version (#149)', () => {
  it('sends its worldgen version and content hash with the join request', async () => {
    const room = new FakeRoom();
    const fetchMock = vi.fn(async () =>
      Response.json({ code: 'ABCDEF', reservation: { name: 'game', roomId: 'ABCDEF' } }),
    );
    const transport = new ColyseusTransport({
      serverUrl: 'http://localhost:2567',
      displayName: 'Me',
      request: { host: true },
      fetch: fetchMock as unknown as typeof fetch,
      client: { consumeSeatReservation: (async () => room) as never, reconnect: vi.fn() as never },
    });
    const welcome = transport.connect();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject(clientWorldVersion());
    await vi.waitFor(() => expect(room.reconnection.minUptime).toBe(0));
    room.deliver('WELCOME', WELCOME);
    await expect(welcome).resolves.toEqual(WELCOME);
    transport.disconnect();
  });

  it('refuses a server whose world would differ, with VERSION_MISMATCH', async () => {
    for (const change of [
      { worldContentHash: '0123456789abcdef' },
      { worldgenVersion: WELCOME.worldgenVersion! + 1 },
      { worldgenVersion: undefined, worldContentHash: undefined },
    ]) {
      const room = new FakeRoom();
      const transport = transportWith(room);
      const welcome = transport.connect();
      await vi.waitFor(() => expect(room.reconnection.minUptime).toBe(0));
      room.deliver('WELCOME', { ...WELCOME, ...change });
      await expect(welcome).rejects.toMatchObject({ code: 'VERSION_MISMATCH' });
      expect(room.left).toEqual([true]);
    }
  });

  it('ends the game with VERSION_MISMATCH if a reconnect lands on another world', async () => {
    const room = new FakeRoom();
    const transport = transportWith(room);
    const drops: TransportError[] = [];
    transport.onDisconnect((e) => drops.push(e));
    await connected(room, transport);
    room.deliver('WELCOME', { ...WELCOME, worldContentHash: '0123456789abcdef' });
    expect(drops.map((e) => e.code)).toEqual(['VERSION_MISMATCH']);
    expect(room.left).toEqual([true]);
  });
});

describe('ColyseusTransport simulated wire (?netsim=wire)', () => {
  it('delays and drops raw snapshots below the decoder, and the delta chain survives', async () => {
    vi.useFakeTimers();
    const due: { at: number; fn: () => void }[] = [];
    let now = 0;
    let drop = false;
    const clock = {
      now: () => now,
      schedule: (fn: () => void, delayMs: number) => due.push({ at: now + delayMs, fn }),
      random: () => (drop ? 0 : 0.99),
    };
    const advance = (ms: number) => {
      now += ms;
      for (const d of due.filter((d) => d.at <= now)) d.fn();
      due.splice(0, due.length, ...due.filter((d) => d.at > now));
    };
    const room = new FakeRoom();
    const transport = new ColyseusTransport({
      serverUrl: 'http://server',
      request: { host: true },
      displayName: 'Me',
      network: { latencyMs: 100, jitterMs: 0, loss: 0.5 },
      networkClock: clock,
      fetch: (async () =>
        new Response(JSON.stringify({ code: 'ABCDEF', reservation: {} }))) as typeof fetch,
      client: {
        consumeSeatReservation: async () => room as never,
        reconnect: async () => room as never,
      },
    });
    const got: number[] = [];
    transport.onSnapshot((m) => got.push(m.tick));
    const welcome = transport.connect();
    await vi.waitFor(() => expect(room.reconnection.minUptime).toBe(0));
    room.deliver('WELCOME', WELCOME);
    await welcome;
    const stream = new SnapshotStream({ viewer: 1 });
    const roster = new RosterTracker();
    const world = (tick: number) => ({
      tick,
      timeMs: tick * TICK_MS,
      phase: 'DAY' as const,
      entities: {
        1: {
          kind: 'PLAYER' as const,
          transform: { x: tick, y: 0, z: 0, yaw: 0 },
          velocity: { x: 20, y: 0, z: 0 },
          player: {
            playerId: 'me',
            displayName: 'Me',
            appearance: DEFAULT_APPEARANCE,
            pitch: 0,
            grounded: true,
            movement: 'WALK' as const,
            connected: true,
            stamina: 100,
          },
        },
      },
    });
    const serverSend = (tick: number) => {
      const diff = roster.update(world(tick));
      if (diff) room.deliver('ROSTER', diff);
      room.deliver('SNAPSHOT', stream.encode(wireFrame(world(tick)), tick));
    };
    serverSend(1);
    expect(got).toEqual([]); // still on the wire
    advance(50);
    expect(got).toEqual([1]);
    vi.advanceTimersByTime(TICK_MS); // no input carried the ack, so it goes on its own...
    expect(room.sent.find(([type]) => type === 'ACK')).toBeUndefined();
    advance(50); // ...after half the round trip
    const ack = room.sent.find(([type]) => type === 'ACK');
    expect(ack?.[1]).toEqual({ type: 'ACK', tick: 1 });
    stream.ack(1);
    drop = true;
    serverSend(2); // lost on the wire
    drop = false;
    serverSend(3); // a delta against tick 1, which the client has
    advance(50);
    expect(got).toEqual([1, 3]);

    // An INPUT still on the wire when the connection drops is lost with it: it never reaches the
    // SDK's send queue, which would replay it (old input numbering) after the reconnect.
    room.sent.length = 0;
    transport.sendInput([emptyInput(400, 400)]);
    transport.sendIntent({ type: 'CHAT', text: 'hi' }); // reliable: kept, like the SDK's queue
    room.fireDrop();
    advance(50);
    room.fireReconnect('ABCDEF:token-2');
    room.deliver('WELCOME', { ...WELCOME, tick: 99 });
    advance(50);
    expect(room.sent.map(([type]) => type)).toEqual(['INTENT']);
    transport.sendInput([emptyInput(1, 101)]); // the new numbering goes through
    advance(50);
    expect(room.sent.map(([type]) => type)).toEqual(['INTENT', 'INPUT']);
    transport.disconnect();
  });
});

describe('ColyseusTransport reconnection', () => {
  it('retries for the whole window, holds inputs, and reports the reconnect', async () => {
    const room = new FakeRoom();
    const transport = transportWith(room);
    const changes: ConnectionChange[] = [];
    transport.onConnectionChange((c) => changes.push(c));
    await expect(connected(room, transport)).resolves.toEqual(WELCOME);
    // The SDK's defaults (give up after ~1 min, never in the first 5 s) are lifted.
    expect(room.reconnection).toMatchObject({ minUptime: 0, maxDelay: 5000, minDelay: 250 });
    expect(room.reconnection.maxRetries).toBeGreaterThan(1e6);
    expect(loadResumeTicket()).toEqual({ token: 'ABCDEF:token-1', code: 'ABCDEF' });

    // The lobby can arrive right after WELCOME, before anyone subscribes: it is replayed.
    const lobby = { phase: 'LOBBY', players: [], settings: {}, acceptingPlayers: true };
    room.deliver('LOBBY', { type: 'LOBBY', lobby });
    const seen: unknown[] = [];
    transport.onLobby((m) => seen.push(m.lobby));
    expect(seen).toEqual([lobby]);

    room.fireDrop();
    expect(changes).toEqual([{ state: 'RECONNECTING' }]);
    transport.sendInput([emptyInput(1, 1)]);
    expect(room.sent).toEqual([]); // nothing queued up to replay after the reconnect

    room.fireReconnect('ABCDEF:token-2');
    room.deliver('WELCOME', { ...WELCOME, tick: 99 });
    expect(changes[1]).toEqual({ state: 'RECONNECTED', welcome: { ...WELCOME, tick: 99 } });
    // The new token replaces the old one, for a reload after this point.
    expect(loadResumeTicket()?.token).toBe('ABCDEF:token-2');
    transport.sendInput([emptyInput(2, 2)]);
    expect(room.sent).toHaveLength(1);

    transport.disconnect();
    expect(room.left).toEqual([true]);
    expect(loadResumeTicket()).toBeNull();
  });

  it('gives up with RECONNECT_EXPIRED once the window is over', async () => {
    const room = new FakeRoom();
    const transport = transportWith(room);
    const errors: TransportError[] = [];
    transport.onDisconnect((e) => errors.push(e));
    await connected(room, transport);
    vi.useFakeTimers();
    room.fireDrop();
    vi.advanceTimersByTime(1_000); // the window
    expect(room.left).toEqual([]);
    vi.advanceTimersByTime(5_000); // plus grace
    expect(room.left).toEqual([true]);
    expect(errors.map((e) => e.code)).toEqual(['RECONNECT_EXPIRED']);
    expect(loadResumeTicket()).toBeNull();
  });

  it('reports a plain DISCONNECTED when the server closes the room', async () => {
    const room = new FakeRoom();
    const transport = transportWith(room);
    const errors: TransportError[] = [];
    transport.onDisconnect((e) => errors.push(e));
    await connected(room, transport);
    room.fireLeave();
    expect(errors.map((e) => e.code)).toEqual(['DISCONNECTED']);
    expect(loadResumeTicket()).toBeNull();
  });

  it('resumes from a ticket, or explains why it cannot', async () => {
    const room = new FakeRoom();
    const reconnect = vi.fn(async () => room as never);
    const ticket = { token: 'ABCDEF:token-1', code: 'ABCDEF' };
    const transport = transportWith(room, { resume: ticket }, reconnect);
    await expect(connected(room, transport)).resolves.toEqual(WELCOME);
    expect(reconnect).toHaveBeenCalledWith('ABCDEF:token-1');
    expect(transport.code).toBe('ABCDEF');

    saveResumeTicket(ticket);
    const expired = transportWith(room, { resume: ticket }, async () => {
      throw new MatchMakeError('expired', 4212);
    });
    await expect(expired.connect()).rejects.toMatchObject({ code: 'RECONNECT_EXPIRED' });
    expect(loadResumeTicket()).toBeNull();
    const offline = transportWith(room, { resume: ticket }, async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(offline.connect()).rejects.toMatchObject({ code: 'SERVER_UNREACHABLE' });
  });
});

describe('GameSession across a reconnect', () => {
  class ScriptedTransport implements GameTransport {
    readonly snapshots = new Emitter<SnapshotMessage>();
    readonly changes = new Emitter<ConnectionChange>();
    sent: InputCommand[][] = [];
    connect = async () => WELCOME;
    sendInput(commands: readonly InputCommand[]) {
      this.sent.push([...commands]);
    }
    sendIntent = () => 1;
    onSnapshot = (h: (m: SnapshotMessage) => void) => this.snapshots.on(h);
    onEvent = () => () => undefined;
    onIntentResult = () => () => undefined;
    onConnectionChange = (h: (c: ConnectionChange) => void) => this.changes.on(h);
    onLobby = () => () => undefined;
    onDisconnect = () => () => undefined;
    disconnect() {}
  }
  const me = (x: number): EntityState => ({
    kind: 'PLAYER',
    transform: { x, y: 0, z: 0, yaw: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    player: {
      playerId: 'me',
      displayName: 'Me',
      pitch: 0,
      grounded: true,
      movement: 'IDLE',
      connected: true,
      appearance: DEFAULT_APPEARANCE,
    },
  });
  const snap = (tick: number, x: number, ack: number): SnapshotMessage => ({
    type: 'SNAPSHOT',
    tick,
    timeMs: tick * 50,
    phase: 'DAY',
    baseTick: null,
    ack,
    entities: { 1: me(x) },
    removed: [],
  });

  it('holds input while reconnecting, then restarts acks and prediction', async () => {
    const t = new ScriptedTransport();
    const session = new GameSession(t, { interpolationDelayMs: 100, now: () => 0 });
    await session.start();
    const spawns: number[] = [];
    const disposed: number[] = [];
    session.enablePrediction((spawn) => {
      spawns.push(spawn.x);
      const state = { ...spawn, lastSeq: 0, current: undefined } as never;
      return {
        state,
        predict: () => state,
        reconcile: () => state,
        dispose: () => void disposed.push(spawn.x),
      };
    });
    t.snapshots.emit(snap(1, 5, 0));
    session.sendInput(emptyInput(1, 1));
    session.sendInput(emptyInput(2, 2));
    expect(session.inputs.pending).toHaveLength(2);

    t.changes.emit({ state: 'RECONNECTING' });
    expect(gameStore.getState().reconnecting).toBe(true);
    expect(session.reconnecting).toBe(true);
    session.sendInput(emptyInput(3, 3));
    expect(t.sent).toHaveLength(2);

    t.changes.emit({ state: 'RECONNECTED', welcome: WELCOME });
    expect(gameStore.getState().reconnecting).toBe(false);
    expect(session.inputs.pending).toHaveLength(0);
    expect(session.prediction).toBeNull();
    expect(disposed).toEqual([5]);
    // The next snapshot (the character may have moved meanwhile) seeds a fresh predictor.
    t.snapshots.emit(snap(40, 9, 0));
    session.reconcilePending(); // the next frame
    expect(spawns).toEqual([5, 9]);
    session.sendInput(emptyInput(4, 4));
    expect(t.sent.at(-1)?.map((c) => c.seq)).toEqual([4]);
    session.stop();
  });
});
