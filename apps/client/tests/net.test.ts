import {
  DEFAULT_APPEARANCE,
  DEFAULT_LOBBY_SETTINGS,
  MAX_INPUTS_PER_MESSAGE,
  PROTOCOL_VERSION,
  RosterTracker,
  SnapshotStream,
  emptyInput,
  wireFrame,
  type EntityState,
  type EventsMessage,
  type InputCommand,
  type Intent,
  type IntentResultMessage,
  type LobbyMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import { idleCombat } from '@fch/sim';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ColyseusTransport, serverEndpoint } from '../src/net/colyseus-transport';
import { createTransport, parseGameLaunch, serverUrl } from '../src/net/create-transport';
import { Emitter } from '../src/net/emitter';
import { EntityMirror } from '../src/net/entity-mirror';
import { SnapshotReceiver } from '../src/net/snapshot-receiver';
import { NetMeter } from '../src/engine/perf/net-meter';
import { GameSession } from '../src/net/game-session';
import { InputSender, MAX_PENDING_INPUTS } from '../src/net/input-sender';
import { WorkerTransport } from '../src/net/worker-transport';
import {
  SimulatedNetworkTransport,
  parseNetworkConditions,
  type SimulatorClock,
} from '../src/net/network-simulator';
import { ServerClock } from '../src/net/server-clock';
import { TransportError, type ConnectionChange, type GameTransport } from '../src/net/transport';
import { dispatchIntent, gameStore, resetGameState } from '../src/state/game-store';
import { clientWorldVersion } from '../src/world-version';

// These tests pick transports; they don't need the generated world. Generating it in full
// (scatter, points of interest, landmarks since #26) takes seconds on a busy CI runner.
vi.mock('../src/world', () => ({
  worldForSeed: (seed: string) => ({ seed }),
}));

const ME = { displayName: 'Me', appearance: DEFAULT_APPEARANCE };

function player(x: number, z = 0): EntityState {
  return {
    kind: 'PLAYER',
    transform: { x, y: 0, z, yaw: 0 },
    player: {
      playerId: 'p',
      displayName: 'P',
      pitch: 0,
      grounded: true,
      movement: 'IDLE',
      connected: true,
      appearance: DEFAULT_APPEARANCE,
    },
  };
}

function snap(
  tick: number,
  entities: Record<number, EntityState>,
  extra: Partial<SnapshotMessage> = {},
): SnapshotMessage {
  return {
    type: 'SNAPSHOT',
    tick,
    timeMs: tick * 50,
    phase: 'DAY',
    baseTick: null,
    ack: 0,
    entities,
    removed: [],
    ...extra,
  };
}

describe('InputSender', () => {
  const cmd = (seq: number): InputCommand => emptyInput(seq, seq);

  it('sends the newest unacknowledged commands, capped per message', () => {
    const s = new InputSender();
    let batch: InputCommand[] = [];
    for (let i = 1; i <= 12; i++) batch = s.push(cmd(i));
    expect(batch.map((c) => c.seq)).toEqual(
      Array.from({ length: MAX_INPUTS_PER_MESSAGE }, (_, i) => 12 - MAX_INPUTS_PER_MESSAGE + 1 + i),
    );
    s.ack(10);
    expect(s.pending.map((c) => c.seq)).toEqual([11, 12]);
    expect(s.push(cmd(13)).map((c) => c.seq)).toEqual([11, 12, 13]);
  });

  it('ignores old acks and bounds memory without acks', () => {
    const s = new InputSender();
    s.push(cmd(1));
    s.ack(1);
    s.ack(0);
    expect(s.lastAcked).toBe(1);
    s.push(cmd(1)); // already acked: not kept
    expect(s.pending).toHaveLength(0);
    for (let i = 2; i < 100; i++) s.push(cmd(i));
    expect(s.pending).toHaveLength(MAX_PENDING_INPUTS);
  });
});

describe('ServerClock', () => {
  it('locks onto the least-delayed arrival and drifts down slowly', () => {
    const clock = new ServerClock(0.5);
    expect(clock.serverNow(0)).toBeNull();
    clock.observe(1000, 100); // offset 900
    clock.observe(1050, 180); // arrived 30 ms late: offset drifts toward 870
    expect(clock.serverNow(200)).toBeCloseTo(200 + 885);
    clock.observe(1100, 150); // earliest yet: offset jumps to 950
    expect(clock.serverNow(0)).toBe(950);
    expect(clock.synced).toBe(true);
  });
});

describe('SnapshotReceiver', () => {
  it('decodes, meters wire bytes, and acknowledges at most once a tick', () => {
    vi.useFakeTimers();
    const acks: number[] = [];
    const meter = new NetMeter(1000, () => 0);
    meter.enabled = true;
    const receiver = new SnapshotReceiver((tick) => acks.push(tick), meter);
    const stream = new SnapshotStream();
    const tracker = new RosterTracker();
    const world = (tick: number) => ({
      tick,
      timeMs: tick * 50,
      phase: 'DAY' as const,
      entities: { 1: { ...player(tick), velocity: { x: 0, y: 0, z: 0 } } },
    });
    receiver.roster(tracker.update(world(1))!);
    const bytes = stream.encode(wireFrame(world(1)), 0)!;
    expect(receiver.snapshot(bytes)?.entities[1]?.player?.displayName).toBe('P');
    expect(receiver.snapshot(bytes)).toBeNull(); // same tick again
    expect(receiver.snapshot(new Uint8Array([bytes[0]!, 0xff]))).toBeNull(); // truncated: ignored
    expect(receiver.takeAck()).toBe(1);
    expect(receiver.takeAck()).toBeUndefined();
    receiver.snapshot(stream.encode(wireFrame(world(2)), 0)!);
    receiver.snapshot(stream.encode(wireFrame(world(3)), 0)!);
    vi.advanceTimersByTime(50);
    expect(acks).toEqual([3]);
    receiver.reset();
    expect(receiver.snapshot(stream.encode(wireFrame(world(4)), 0)!)?.tick).toBe(4); // keyframe
    receiver.dispose();
    vi.useRealTimers();
  });

  it('reports another wire version once, then ignores snapshots', () => {
    const incompatible = vi.fn();
    const receiver = new SnapshotReceiver(() => {}, new NetMeter(1000, () => 0), incompatible);
    const stream = new SnapshotStream();
    for (let tick = 1; tick <= 5; tick++) {
      const bytes = stream.encode(
        wireFrame({ tick, timeMs: tick * 50, phase: 'DAY', entities: {} }),
        0,
      )!;
      bytes[0] = (bytes[0]! + 1) & 0xff;
      expect(receiver.snapshot(bytes)).toBeNull();
    }
    expect(incompatible).toHaveBeenCalledTimes(1);
    receiver.dispose();
  });
});

describe('EntityMirror', () => {
  it('applies full snapshots, reporting added and removed entities', () => {
    const m = new EntityMirror();
    expect(m.apply(snap(1, { 1: player(0), 2: player(5) }))).toEqual({
      added: [1, 2],
      removed: [],
    });
    expect(m.apply(snap(2, { 1: player(1) }))).toEqual({ added: [], removed: [2] });
    expect([...m.ids()]).toEqual([1]);
    expect(m.toRecord()[1]?.transform?.x).toBe(1);
  });

  it('applies deltas on top of the known state and ignores stale ticks', () => {
    const m = new EntityMirror();
    // A delta before any full snapshot is unusable.
    expect(m.apply(snap(1, { 1: player(0) }, { baseTick: 0 }))).toEqual({ added: [], removed: [] });
    m.apply(snap(2, { 1: player(0), 2: player(5) }));
    const changes = m.apply(snap(3, { 3: player(9) }, { baseTick: 2, removed: [2] }));
    expect(changes).toEqual({ added: [3], removed: [2] });
    expect([...m.ids()].sort()).toEqual([1, 3]);
    expect(m.apply(snap(3, { 4: player(0) }))).toEqual({ added: [], removed: [] });
    expect(m.tick).toBe(3);
  });

  it('takes no interpolation sample from entities held back by interest management', () => {
    const m = new EntityMirror();
    m.apply(snap(1, { 1: player(0), 2: player(0) }));
    m.apply(snap(2, { 1: player(10), 2: player(0) }, { stale: [2] }));
    m.apply(snap(3, { 1: player(20), 2: player(20) }));
    // Entity 2 has samples at ticks 1 and 3 only, so tick 2 is halfway between them.
    expect(m.transformAt(1, 100)?.x).toBeCloseTo(10);
    expect(m.transformAt(2, 100)?.x).toBeCloseTo(10);
  });

  it('interpolates transforms between snapshots', () => {
    const m = new EntityMirror();
    m.apply(snap(1, { 1: player(0) }));
    m.apply(snap(2, { 1: player(10) }));
    expect(m.transformAt(1, 75)?.x).toBeCloseTo(5);
    expect(m.transformAt(1, 500)?.x).toBe(10); // no extrapolation
    expect(m.transformAt(9, 75)).toBeUndefined();
    m.clear();
    expect(m.tick).toBe(-1);
  });
});

/** A scriptable in-memory transport. */
class FakeTransport implements GameTransport {
  readonly snapshots = new Emitter<SnapshotMessage>();
  readonly events = new Emitter<EventsMessage>();
  readonly results = new Emitter<IntentResultMessage>();
  readonly drops = new Emitter<TransportError>();
  readonly changes = new Emitter<ConnectionChange>();
  readonly lobbies = new Emitter<LobbyMessage>();
  sentInputs: InputCommand[][] = [];
  sentIntents: Intent[] = [];
  disconnected = false;
  resyncs = 0;
  welcome: WelcomeMessage = {
    type: 'WELCOME',
    protocolVersion: PROTOCOL_VERSION,
    playerId: 'me',
    entityId: 1,
    mode: 'MULTIPLAYER',
    code: 'ABCDEF',
    seed: 's',
    tick: 0,
  };
  connect = vi.fn(async () => this.welcome);
  sendInput(commands: readonly InputCommand[]) {
    this.sentInputs.push([...commands]);
  }
  sendIntent(intent: Intent) {
    this.sentIntents.push(intent);
    return this.sentIntents.length;
  }
  onSnapshot = (h: (m: SnapshotMessage) => void) => this.snapshots.on(h);
  onEvent = (h: (m: EventsMessage) => void) => this.events.on(h);
  onIntentResult = (h: (m: IntentResultMessage) => void) => this.results.on(h);
  onConnectionChange = (h: (c: ConnectionChange) => void) => this.changes.on(h);
  onLobby = (h: (m: LobbyMessage) => void) => this.lobbies.on(h);
  onDisconnect = (h: (e: TransportError) => void) => this.drops.on(h);
  disconnect() {
    this.disconnected = true;
  }
  requestResync() {
    this.resyncs++;
  }
}

describe('GameSession', () => {
  afterEach(() => resetGameState());

  it('mirrors snapshots into the UI store and acks inputs', async () => {
    let now = 0;
    const t = new FakeTransport();
    const session = new GameSession(t, { interpolationDelayMs: 100, now: () => now });
    const changes: unknown[] = [];
    session.onChange((c) => changes.push(c));
    await session.start();
    expect(gameStore.getState()).toMatchObject({ connected: true, localEntityId: 1 });

    session.sendInput(emptyInput(1, 1));
    session.sendInput(emptyInput(2, 2));
    expect(t.sentInputs.at(-1)?.map((c) => c.seq)).toEqual([1, 2]);

    now = 1000;
    t.snapshots.emit(snap(20, { 1: player(0) }, { ack: 1 }));
    now = 1050;
    t.snapshots.emit(snap(21, { 1: player(10) }, { ack: 2 }));
    expect(session.inputs.pending).toHaveLength(0);
    expect(gameStore.getState().tick).toBe(21);
    expect(changes).toEqual([{ added: [1], removed: [] }]);
    // Server time ≈ local time here (offset 0); drawn 100 ms behind.
    now = 1100;
    expect(session.renderTime()).toBe(1000);
    expect(session.transform(1)?.x).toBe(0);
    now = 1125;
    expect(session.transform(1)?.x).toBeCloseTo(5);

    t.events.emit({
      type: 'EVENTS',
      events: [
        {
          type: 'PHASE_CHANGED',
          tick: 1,
          from: 'DAY',
          to: 'DUSK',
          day: 1,
          startedAtMs: 0,
          endsAtMs: 2000,
          days: 8,
        },
      ],
    });
    expect(gameStore.getState().recentEvents).toHaveLength(1);
    // The HUD's clock follows the authority's phase events (#29).
    expect(gameStore.getState().phaseClock).toEqual({
      phase: 'DUSK',
      day: 1,
      startedAtMs: 0,
      endsAtMs: 2000,
      days: 8,
    });

    expect(dispatchIntent({ type: 'CHAT', text: 'hi' })).toBe(1);
    const lobby = {
      phase: 'LOBBY' as const,
      players: [],
      settings: DEFAULT_LOBBY_SETTINGS,
      acceptingPlayers: true,
    };
    t.lobbies.emit({ type: 'LOBBY', lobby });
    expect(gameStore.getState().lobby).toEqual(lobby);
    const drop = vi.fn();
    session.onDisconnect(drop);
    t.drops.emit(new TransportError('DISCONNECTED'));
    expect(drop).toHaveBeenCalled();
    expect(gameStore.getState().connected).toBe(false);

    session.stop();
    expect(t.disconnected).toBe(true);
    expect(session.prediction).toBeNull();
    expect(dispatchIntent({ type: 'CHAT', text: 'hi' })).toBeNull();
    expect(gameStore.getState().entities).toEqual({});
  });
});

describe('network simulator', () => {
  /** A manual clock: `run(ms)` delivers everything due by then. */
  function manualClock(randoms: number[]) {
    let now = 0;
    const queue: { at: number; fn: () => void }[] = [];
    const clock: SimulatorClock = {
      now: () => now,
      schedule: (fn, delay) => queue.push({ at: now + delay, fn }),
      random: () => randoms.shift() ?? 0,
    };
    return {
      clock,
      run(ms: number) {
        now += ms;
        queue.sort((a, b) => a.at - b.at);
        while (queue[0] && queue[0].at <= now) queue.shift()!.fn();
      },
    };
  }

  it('parses conditions from the query string', () => {
    expect(parseNetworkConditions('?foo=1')).toBeNull();
    expect(parseNetworkConditions('?lag=150&jitter=20&loss=0.05')).toEqual({
      latencyMs: 150,
      jitterMs: 20,
      loss: 0.05,
    });
    expect(parseNetworkConditions('?lag=-5&loss=7&jitter=x')).toEqual({
      latencyMs: 0,
      jitterMs: 0,
      loss: 1,
    });
  });

  it('delays both directions by half the latency plus jitter, in order', () => {
    const t = new FakeTransport();
    // random(): jitter for msg A (1.0 → 40 ms), then msg B (0).
    const { clock, run } = manualClock([1, 0]);
    const net = new SimulatedNetworkTransport(t, { latencyMs: 100, jitterMs: 40, loss: 0 }, clock);
    const got: number[] = [];
    net.onSnapshot((m) => got.push(m.tick));
    t.snapshots.emit(snap(1, {}));
    t.snapshots.emit(snap(2, {}));
    run(49);
    expect(got).toEqual([]);
    run(41); // 90 ms: A due (50 + 40); B was due at 50 but may not overtake A
    expect(got).toEqual([1, 2]);

    net.sendInput([emptyInput(1, 1)]);
    expect(t.sentInputs).toHaveLength(0);
    run(50);
    expect(t.sentInputs).toHaveLength(1);
  });

  it('drops only droppable messages, and maps intent ids through the delay', () => {
    const t = new FakeTransport();
    // random(): loss roll for the snapshot (0 < 0.5 → dropped), jitter rolls after.
    const { clock, run } = manualClock([0]);
    const net = new SimulatedNetworkTransport(t, { latencyMs: 20, jitterMs: 0, loss: 0.5 }, clock);
    const snaps: number[] = [];
    const results: IntentResultMessage[] = [];
    net.onSnapshot((m) => snaps.push(m.tick));
    net.onIntentResult((m) => results.push(m));
    t.snapshots.emit(snap(1, {}));
    run(100);
    expect(snaps).toEqual([]);

    t.sentIntents.push({ type: 'CHAT', text: 'pad' }); // inner ids now start at 2
    const id = net.sendIntent({ type: 'CHAT', text: 'hi' });
    run(10);
    expect(t.sentIntents).toHaveLength(2);
    t.results.emit({ type: 'INTENT_RESULT', requestId: 2, ok: true });
    run(10);
    expect(results).toEqual([{ type: 'INTENT_RESULT', requestId: id, ok: true }]);

    net.disconnect();
    expect(t.disconnected).toBe(true);
  });
});

describe('transport selection', () => {
  it('parses GAME scene launch params', () => {
    expect(parseGameLaunch({})).toEqual({ mode: 'SINGLE_PLAYER' });
    expect(parseGameLaunch({ mode: 'MULTIPLAYER' })).toEqual({ mode: 'MULTIPLAYER', host: true });
    expect(parseGameLaunch({ mode: 'MULTIPLAYER', code: 'ABCDEF' })).toEqual({
      mode: 'MULTIPLAYER',
      host: false,
      code: 'ABCDEF',
    });
  });

  it('resolves the server URL from env, the page origin (builds) or the page host (dev)', () => {
    const page = {
      protocol: 'https:',
      hostname: 'play.example.com',
      origin: 'https://play.example.com',
    };
    expect(serverUrl({ VITE_SERVER_URL: 'https://game.example.com/' }, page)).toBe(
      'https://game.example.com',
    );
    expect(serverUrl({ VITE_SERVER_URL: 'https://game.example.com/ws/' }, page)).toBe(
      'https://game.example.com/ws',
    );
    // A production build defaults to its own origin: Caddy proxies /ws to the server.
    expect(serverUrl({ DEV: false }, page)).toBe('https://play.example.com/ws');
    expect(serverUrl({ VITE_SERVER_URL: '  ', DEV: false }, page)).toBe(
      'https://play.example.com/ws',
    );
    // The dev server defaults to port 2567 on the page's host.
    expect(serverUrl({ DEV: true }, page)).toBe('https://play.example.com:2567');
    expect(
      serverUrl(
        { VITE_SERVER_URL: '  ', DEV: true },
        { ...page, protocol: 'http:', hostname: 'h' },
      ),
    ).toBe('http://h:2567');
  });

  it('keeps the server URL path when building HTTP endpoints', () => {
    expect(serverEndpoint('https://play.example.com/ws', '/games')).toBe(
      'https://play.example.com/ws/games',
    );
    expect(serverEndpoint('http://localhost:2567/', '/games/ABC/join')).toBe(
      'http://localhost:2567/games/ABC/join',
    );
  });

  it('wraps transports in the simulator only in dev with conditions set', async () => {
    vi.stubGlobal(
      'Worker',
      class {
        addEventListener() {}
        postMessage() {}
        terminate() {}
      },
    );
    const local = await createTransport({ mode: 'SINGLE_PLAYER' }, ME, '', true);
    expect(local.transport).toBeInstanceOf(WorkerTransport);
    vi.unstubAllGlobals();
    const mp = await createTransport(
      { mode: 'MULTIPLAYER', host: true },
      ME,
      '?lag=100&jitter=30',
      true,
    );
    expect(mp.transport).toBeInstanceOf(SimulatedNetworkTransport);
    expect(mp.interpolationDelayMs).toBe(130);
    const wire = await createTransport(
      { mode: 'MULTIPLAYER', host: true },
      ME,
      '?lag=100&jitter=30&netsim=wire',
      true,
    );
    // Below the decoder: the multiplayer transport simulates its own wire.
    expect(wire.transport).toBeInstanceOf(ColyseusTransport);
    expect(wire.interpolationDelayMs).toBe(130);
    const prod = await createTransport({ mode: 'MULTIPLAYER', host: true }, ME, '?lag=100', false);
    expect(prod.transport).toBeInstanceOf(ColyseusTransport);
    expect(prod.interpolationDelayMs).toBe(100);
  });
});

describe('ColyseusTransport', () => {
  function transportWith(response: Response | Error) {
    const fetchMock = vi.fn(async () => {
      if (response instanceof Error) throw response;
      return response;
    });
    const transport = new ColyseusTransport({
      serverUrl: 'http://localhost:2567',
      displayName: 'Me',
      request: { host: false, code: 'ABCDEF' },
      fetch: fetchMock as unknown as typeof fetch,
    });
    return { transport, fetchMock };
  }

  it('posts the join request to the code endpoint', async () => {
    const { transport, fetchMock } = transportWith(
      Response.json({ error: { code: 'ROOM_FULL', message: 'full' } }, { status: 409 }),
    );
    await expect(transport.connect()).rejects.toMatchObject({ code: 'ROOM_FULL' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe('http://localhost:2567/games/ABCDEF/join');
    expect(JSON.parse(String(init.body))).toEqual({
      displayName: 'Me',
      protocolVersion: PROTOCOL_VERSION,
      ...clientWorldVersion(),
    });
  });

  it('maps failures to protocol error codes', async () => {
    await expect(
      transportWith(
        Response.json({ error: { code: 'INVALID_CODE' } }, { status: 404 }),
      ).transport.connect(),
    ).rejects.toMatchObject({ code: 'INVALID_CODE' });
    await expect(
      transportWith(new Response('nope', { status: 502 })).transport.connect(),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
    const unreachable = transportWith(new TypeError('Failed to fetch')).transport.connect();
    await expect(unreachable).rejects.toBeInstanceOf(TransportError);
    await expect(unreachable).rejects.toMatchObject({ code: 'SERVER_UNREACHABLE' });
  });

  it('sends nothing before connecting', () => {
    const { transport } = transportWith(new Error('unused'));
    transport.sendInput([emptyInput(1, 1)]);
    expect(transport.sendIntent({ type: 'CHAT', text: 'x' })).toBe(1);
    transport.disconnect();
  });
});

describe('GameSession prediction', () => {
  afterEach(() => resetGameState());

  it('creates the predictor at the first local snapshot, predicts inputs and reconciles', async () => {
    const t = new FakeTransport();
    const session = new GameSession(t, { interpolationDelayMs: 100, now: () => 0 });
    await session.start();
    const calls: string[] = [];
    let x = 0;
    session.enablePrediction((spawn) => {
      calls.push(`spawn ${spawn.x}`);
      x = spawn.x;
      const state = () => ({
        x,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        grounded: true,
        mode: 'IDLE' as const,
        stamina: 0,
        sinceDrain: 0,
        exhausted: false,
        prevButtons: 0,
        lastSeq: 0,
        current: undefined,
        combat: idleCombat(),
      });
      return {
        get state() {
          return state();
        },
        predict(cmd: InputCommand) {
          calls.push(`predict ${cmd.seq}`);
          x += 1;
          return state();
        },
        reconcile(server: { x: number }, ack: number, pending: readonly InputCommand[]) {
          calls.push(`reconcile ${ack} [${pending.map((c) => c.seq).join(',')}]`);
          x = server.x + pending.length;
          return state();
        },
        dispose() {
          calls.push('dispose');
        },
      };
    });
    session.sendInput(emptyInput(1, 1)); // before any snapshot: sent, not predicted
    t.snapshots.emit(snap(1, { 1: { ...player(5), velocity: { x: 0, y: 0, z: 0 } } }, { ack: 0 }));
    session.sendInput(emptyInput(2, 2));
    t.snapshots.emit(snap(2, { 1: { ...player(6), velocity: { x: 0, y: 0, z: 0 } } }, { ack: 1 }));
    session.reconcilePending(); // the next frame
    expect(calls).toEqual(['spawn 5', 'reconcile 0 [1]', 'predict 2', 'reconcile 1 [2]']);
    expect(session.prediction?.render(1, 0).transform.x).toBeCloseTo(7, 5);
    session.stop();
    expect(calls.at(-1)).toBe('dispose');
  });
  it('mirrors the player own equipment into prediction, before and after it exists', async () => {
    const t = new FakeTransport();
    const session = new GameSession(t, { interpolationDelayMs: 100, now: () => 0 });
    await session.start();
    const mirrored: string[] = [];
    session.enablePrediction((spawn) => {
      const state = { ...spawn, mode: 'IDLE' as const, sinceDrain: 0, exhausted: false };
      const full = {
        ...state,
        prevButtons: 0,
        lastSeq: 0,
        current: undefined,
        combat: idleCombat(),
      };
      return {
        state: full,
        predict: () => full,
        reconcile: () => full,
        dispose: () => {},
        setEquipment: (equipment, stats) => {
          mirrored.push(`${equipment.MAIN_HAND?.itemId ?? 'none'} ${stats?.MOVE_SPEED}`);
        },
      };
    });
    const equipment = (itemId: string | null, entityId = 1) => ({
      type: 'EQUIPMENT_CHANGED' as const,
      tick: 1,
      audience: 'me',
      entityId,
      reason: 'SYNC' as const,
      equipment: {
        HEAD: null,
        BODY: null,
        HANDS: null,
        FEET: null,
        MAIN_HAND: itemId ? { instanceId: 1, itemId, count: 1 } : null,
        OFF_HAND: null,
        TRINKET_1: null,
        TRINKET_2: null,
      },
      stats: { MOVE_SPEED: itemId ? 0.95 : 1 },
    });
    t.events.emit({ type: 'EVENTS', events: [equipment('item.splitting-maul')] });
    expect(mirrored).toEqual([]); // no predictor yet: kept for when it is made
    t.snapshots.emit(snap(1, { 1: { ...player(0), velocity: { x: 0, y: 0, z: 0 } } }, { ack: 0 }));
    session.reconcilePending(); // the next frame makes the predictor
    expect(mirrored).toEqual(['item.splitting-maul 0.95']);
    t.events.emit({ type: 'EVENTS', events: [equipment(null, 2), equipment(null)] });
    expect(mirrored).toEqual(['item.splitting-maul 0.95', 'none 1']);
    session.stop();
  });

  it('asks for the exact motion when prediction falls out of sync, and replays from it', async () => {
    const t = new FakeTransport();
    let now = 0;
    const session = new GameSession(t, { interpolationDelayMs: 100, now: () => now });
    await session.start();
    const exacts: boolean[] = [];
    let synced = true;
    let x = 0;
    session.enablePrediction((spawn) => {
      x = spawn.x;
      const state = () => ({
        x,
        y: 0,
        z: 0,
        yaw: 0,
        pitch: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        grounded: true,
        mode: 'IDLE' as const,
        stamina: 0,
        sinceDrain: 0,
        exhausted: false,
        prevButtons: 0,
        lastSeq: 0,
        current: undefined,
        combat: idleCombat(),
      });
      return {
        get state() {
          return state();
        },
        get synced() {
          return synced;
        },
        predict: () => state(),
        reconcile(server: { x: number }, _ack: number, _p: unknown, exact = false) {
          exacts.push(exact);
          x = server.x;
          if (exact) synced = true;
          return state();
        },
        dispose() {},
      };
    });
    const body = (px: number) => ({ ...player(px), velocity: { x: 0, y: 0, z: 0 } });
    // One frame per snapshot.
    const emit = (m: SnapshotMessage) => {
      t.snapshots.emit(m);
      session.reconcilePending();
    };
    const motion = { x: 5.000001, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0 };
    const exact = { ...motion, grounded: true, stamina: 0 };
    // Join: the server's exact motion rides with the first snapshot.
    emit(snap(1, { 1: body(5) }, { motion: exact }));
    expect(exacts).toEqual([true]);
    expect(session.prediction?.render(1, 0).transform.x).toBe(5.000001);
    expect(t.resyncs).toBe(0);
    // A disagreement: one RESYNC, not one per snapshot while the answer is in flight...
    synced = false;
    emit(snap(2, { 1: body(6) }));
    emit(snap(3, { 1: body(6) }));
    expect(t.resyncs).toBe(1);
    // ...but again if no answer came within a second.
    now = 1500;
    emit(snap(4, { 1: body(6) }));
    expect(t.resyncs).toBe(2);
    emit(snap(5, { 1: body(6) }, { motion: { ...exact, x: 6.25 } }));
    expect(exacts).toEqual([true, false, false, false, true]);
    expect(session.prediction?.synced).toBe(true);
    emit(snap(6, { 1: body(6) }));
    expect(t.resyncs).toBe(2);
    session.stop();
  });
});
