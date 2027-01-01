import {
  DEFAULT_APPEARANCE,
  PROTOCOL_VERSION,
  RosterView,
  SnapshotAssembler,
  SnapshotDecoder,
  emptyInput,
  type ClientMessage,
  type ServerMessage,
  type SnapshotMessage,
} from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { describe, expect, it, vi } from 'vitest';
import { DeathRulesType } from '@fch/content';
import { gameContent } from '../src/content';
import { LOCAL_PLAYER_ID, LocalGameHost } from '../src/net/local-host';
import { SPAR_TEEN_ID, sparDeathRules, sparDownRules } from '../src/net/sparring';
import { WorkerTransport, type WorkerPort } from '../src/net/worker-transport';
import { transferables, type FromWorker, type ToWorker } from '../src/net/worker/messages';

/** The host's messages as the client sees them: binary snapshots decoded, roster joined in. */
function decodeAll(sent: readonly ServerMessage[]): (SnapshotMessage & { keyframe: boolean })[] {
  const roster = new RosterView();
  const assembler = new SnapshotAssembler(roster);
  const decoder = new SnapshotDecoder();
  const out: (SnapshotMessage & { keyframe: boolean })[] = [];
  for (const m of sent) {
    if (m.type === 'ROSTER') roster.apply(m);
    if (m.type !== 'SNAPSHOT') continue;
    const d = decoder.decode(m.bytes);
    if (d) out.push({ ...assembler.assemble(d), keyframe: d.keyframe });
  }
  return out;
}

/**
 * An in-process stand-in for the sim worker: messages cross through structuredClone (as
 * postMessage does) and are delivered asynchronously, and the other side runs a real
 * LocalGameHost, exactly like worker/sim.worker.ts.
 */
class FakeWorker implements WorkerPort {
  listeners: ((e: MessageEvent<FromWorker>) => void)[] = [];
  private errorListeners: ((e: ErrorEvent) => void)[] = [];
  host: LocalGameHost | null = null;
  gameId = -1;
  received: ToWorker[] = [];
  terminated = false;
  clock = 0;

  postMessage(message: ToWorker): void {
    const copy = structuredClone(message);
    this.received.push(copy);
    queueMicrotask(() => this.handle(copy));
  }

  addEventListener(type: 'message' | 'error', listener: never): void {
    if (type === 'message') this.listeners.push(listener);
    else this.errorListeners.push(listener);
  }

  removeEventListener(type: 'message' | 'error', listener: never): void {
    if (type === 'message') this.listeners = this.listeners.filter((l) => l !== listener);
    else this.errorListeners = this.errorListeners.filter((l) => l !== listener);
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(message: FromWorker): void {
    const copy = structuredClone(message);
    queueMicrotask(() => {
      for (const l of this.listeners) l({ data: copy } as MessageEvent<FromWorker>);
    });
  }

  crash(message: string): void {
    for (const l of this.errorListeners) l({ message } as ErrorEvent);
  }

  /** Mirrors worker/sim.worker.ts. */
  private handle(message: ToWorker): void {
    if (message.type === 'INIT') return; // the sim is initialized by the test setup
    if (message.type === 'START') {
      this.host?.stop();
      const id = message.gameId;
      this.gameId = id;
      this.host = new LocalGameHost(
        message.options,
        (m) => this.emit({ type: 'SERVER', gameId: id, message: m }),
        () => this.clock,
      );
      void this.host.start(simModule, false);
      return;
    }
    if (message.gameId !== this.gameId) return;
    if (message.type === 'STOP') this.host?.stop();
    else if (message.type === 'PROFILE') this.host?.setProfiling(message.on);
    else if (message.type === 'PAUSE') this.host?.setPaused(message.paused);
    else if (message.type === 'ALIVE') this.host?.alive();
    else this.host?.receive(message.message);
  }
}

const options = { seed: 'test', displayName: 'Solo', staticWorld: testStaticWorld(), bots: 2 };

describe('LocalGameHost', () => {
  it('speaks the multiplayer protocol: WELCOME, snapshots with acks, intent results', async () => {
    const sent: ServerMessage[] = [];
    let now = 0;
    const host = new LocalGameHost(
      options,
      (m) => sent.push(m),
      () => now,
    );
    await host.start(simModule, false);
    expect(sent[0]).toMatchObject({
      type: 'WELCOME',
      protocolVersion: PROTOCOL_VERSION,
      playerId: LOCAL_PLAYER_ID,
      mode: 'SINGLE_PLAYER',
      code: null,
    });
    // The whole roster, the player's exact motion (for prediction), then a keyframe.
    expect(sent[1]).toMatchObject({ type: 'ROSTER', full: true });
    expect(sent[2]).toMatchObject({
      type: 'MOTION',
      tick: 0,
      motion: { grounded: expect.any(Boolean) },
    });
    expect(sent[3]).toMatchObject({ type: 'SNAPSHOT', bytes: expect.any(Uint8Array) });
    const first = decodeAll(sent)[0]!;
    expect(first.keyframe).toBe(true);
    expect(first.entities[(sent[0] as { entityId: number }).entityId]?.player).toMatchObject({
      playerId: LOCAL_PLAYER_ID,
      displayName: 'Solo',
    });
    // The local player's (empty) inventory follows, once.
    const synced = sent.flatMap((m) => (m.type === 'EVENTS' ? m.events : []));
    expect(synced.filter((e) => e.type === 'INVENTORY_CHANGED')).toEqual([
      expect.objectContaining({ reason: 'SYNC', audience: LOCAL_PLAYER_ID }),
    ]);
    // And its equipment and stats.
    expect(synced.filter((e) => e.type === 'EQUIPMENT_CHANGED')).toEqual([
      expect.objectContaining({ reason: 'SYNC', audience: LOCAL_PLAYER_ID }),
    ]);
    expect(Object.keys(first.entities)).toHaveLength(3); // player + 2 bots

    const input: ClientMessage = {
      type: 'INPUT',
      commands: [{ ...emptyInput(1, 1), moveY: 1 }],
    };
    host.receive(input);
    host.receive({ type: 'INPUT', commands: [{ seq: 'bad' }] as never }); // sanitized away
    // The client acknowledged the keyframe (on its next input): the next snapshot is a delta.
    host.receive({ type: 'ACK', tick: first.tick });
    now = 120; // two ticks
    host.update();
    const latest = decodeAll(sent).at(-1)!;
    expect(latest.tick).toBe(2);
    expect(latest.ack).toBe(1);
    expect(latest.keyframe).toBe(false);
    // Exact motion is sent again only when the client asks (RESYNC), with the next snapshot.
    const motions = () => sent.filter((m) => m.type === 'MOTION');
    expect(motions()).toHaveLength(1);
    host.receive({ type: 'RESYNC' });
    now = 180;
    host.update();
    expect(motions()).toHaveLength(2);
    expect(sent.at(-1)).toMatchObject({ type: 'SNAPSHOT' });
    expect(sent.at(-2)).toMatchObject({ type: 'MOTION', tick: decodeAll(sent).at(-1)!.tick });
    // With the combat and stamina bookkeeping prediction cannot follow (ADR 0031).
    expect(sent.at(-2)).toMatchObject({
      motion: { combat: { action: 'NONE', elapsed: 0, duration: 0 }, exhausted: false },
    });

    host.receive({ type: 'INTENT', requestId: 3, intent: { type: 'CHAT', text: 'hi' } });
    expect(sent.at(-1)).toEqual({
      type: 'INTENT_RESULT',
      requestId: 3,
      ok: false,
      reason: 'UNSUPPORTED_INTENT',
    });
    // In-game intents reach the sim, which decides them (an empty inventory has no stack 1).
    host.receive({ type: 'INTENT', requestId: 4, intent: { type: 'USE_ITEM', itemInstanceId: 1 } });
    expect(sent.at(-1)).toEqual({
      type: 'INTENT_RESULT',
      requestId: 4,
      ok: false,
      reason: 'NO_SUCH_ITEM',
    });
    host.stop();
    host.update(); // no-op once stopped
  });
  it('spawns the sparring ground (#40): scripted fighters that the sim lets fight', async () => {
    const sent: ServerMessage[] = [];
    let now = 0;
    const host = new LocalGameHost(
      {
        ...options,
        bots: 0,
        sparring: { teenAppearance: { ...DEFAULT_APPEARANCE, ageBand: 'TEEN' } },
      },
      (m) => sent.push(m),
      () => now,
    );
    await host.start(simModule, false);
    const kinds = () =>
      Object.values(decodeAll(sent).at(-1)!.entities)
        .map((e) => e.kind)
        .sort();
    // The player, the sparring teen, and the duelist, target and executioner.
    expect(kinds()).toEqual(['ENEMY', 'ENEMY', 'ENEMY', 'PLAYER', 'PLAYER']);
    // Within a few seconds the scripted fighters have attacked (the sim decides what lands).
    for (let i = 0; i < 100; i++) {
      now += 50;
      host.update();
    }
    const events = sent.flatMap((m) => (m.type === 'EVENTS' ? m.events : []));
    expect(events.some((e) => e.type === 'ATTACK_STARTED')).toBe(true);
    host.stop();
  });

  it('?spar=1: the executioner stands idle once the teen is down, so a player walking past is not hit (#397 gate)', async () => {
    const sent: ServerMessage[] = [];
    let now = 0;
    const host = new LocalGameHost(
      {
        ...options,
        bots: 0,
        downedRulesOn: true,
        sparring: {
          teenAppearance: { ...DEFAULT_APPEARANCE, ageBand: 'TEEN' },
          deathRules: sparDeathRules(gameContent().all(DeathRulesType)[0]!),
        },
      },
      (m) => sent.push(m),
      () => now,
    );
    await host.start(simModule, false);
    const events = () => sent.flatMap((m) => (m.type === 'EVENTS' ? m.events : []));
    const step = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        now += 50;
        host.update();
      }
    };
    let waited = 0;
    while (!events().some((e) => e.type === 'PLAYER_DOWNED' && e.playerId === SPAR_TEEN_ID)) {
      step(20);
      waited += 20;
      expect(waited, 'the executioner downs the teen').toBeLessThan(2000);
    }
    // Where the walk away from the body passes (hit there for 26 before): beside the teen, in the
    // executioner's swing.
    const sim = (host as unknown as { sim: simModule.Sim }).sim;
    const down = events().find((e) => e.type === 'PLAYER_DOWNED' && e.playerId === SPAR_TEEN_ID);
    const teen = sim.snapshot().entities[(down as { entityId: number }).entityId]!.transform!;
    const at = sim.getPlayerMotion(LOCAL_PLAYER_ID)!;
    sim.setPlayerMotion(LOCAL_PLAYER_ID, { ...at, x: teen.x, z: teen.z - 0.72 });
    const heavyBefore = events().filter(
      (e) => e.type === 'ATTACK_STARTED' && e.attack === 'HEAVY',
    ).length;
    step(400);
    expect(events().filter((e) => e.type === 'ATTACK_STARTED' && e.attack === 'HEAVY').length).toBe(
      heavyBefore,
    );
    expect(events().some((e) => e.type === 'PLAYER_DOWNED' && e.playerId === LOCAL_PLAYER_ID)).toBe(
      false,
    );
    host.stop();
  });

  it('?spar=down (#42): the executioner comes once you walk away, downs you once; you wake at camp', async () => {
    const sent: ServerMessage[] = [];
    let now = 0;
    const rules = sparDownRules(gameContent().all(DeathRulesType)[0]!);
    const host = new LocalGameHost(
      { ...options, bots: 0, downedRulesOn: true, sparring: { downYou: true, deathRules: rules } },
      (m) => sent.push(m),
      () => now,
    );
    await host.start(simModule, false);
    const events = () => sent.flatMap((m) => (m.type === 'EVENTS' ? m.events : []));
    const step = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        now += 50;
        host.update();
      }
    };
    // Nobody stands in the way, and nobody comes while the player stays where they started.
    expect(Object.values(decodeAll(sent).at(-1)!.entities).map((e) => e.kind)).toEqual(['PLAYER']);
    step(100);
    expect(events().some((e) => e.type === 'PLAYER_DOWNED')).toBe(false);
    // Walked away: the executioner appears beside them and downs them.
    const sim = (host as unknown as { sim: simModule.Sim }).sim;
    const at = sim.getPlayerMotion(LOCAL_PLAYER_ID)!;
    sim.setPlayerMotion(LOCAL_PLAYER_ID, { ...at, x: at.x + 6 });
    step(600);
    const downed = events().filter((e) => e.type === 'PLAYER_DOWNED');
    expect(downed.length).toBeGreaterThan(0);
    // It stands down: the full (team-length) bleed-out runs, then they wake at camp, once.
    step(rules.bleedOutSeconds * 20 + 40);
    const woke = events().filter((e) => e.type === 'PLAYER_RESPAWNED');
    expect(woke).toHaveLength(1);
    expect(
      events().filter((e) => e.type === 'PLAYER_DOWNED' && e.reason === 'DOWNED'),
    ).toHaveLength(1);
    host.stop();
  });
});

describe('sim worker messages', () => {
  it('transfers snapshot bytes instead of cloning them', () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const message: FromWorker = { type: 'SERVER', gameId: 1, message: { type: 'SNAPSHOT', bytes } };
    expect(transferables(message)).toEqual([bytes.buffer]);
    const moved = structuredClone(message, { transfer: transferables(message) });
    expect(bytes.byteLength).toBe(0); // detached: moved, not copied
    expect(moved).toMatchObject({ message: { bytes: new Uint8Array([1, 2, 3]) } });
    expect(transferables({ type: 'READY' })).toEqual([]);
  });
});

describe('WorkerTransport', () => {
  it('runs a game through the worker with protocol messages only', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerTransport(worker, options);
    const snapshots: SnapshotMessage[] = [];
    transport.onSnapshot((m) => snapshots.push(m));
    const welcome = await transport.connect();
    expect(welcome).toMatchObject({ type: 'WELCOME', mode: 'SINGLE_PLAYER' });
    expect(worker.received[0]).toMatchObject({ type: 'START', options: { seed: 'test' } });
    expect(worker.received.every((m) => 'gameId' in m && m.gameId === worker.gameId)).toBe(true);

    transport.sendInput([{ ...emptyInput(1, 1), moveY: 1 }]);
    transport.sendInput([]); // nothing sent
    const results: unknown[] = [];
    transport.onIntentResult((m) => results.push(m));
    expect(transport.sendIntent({ type: 'CHAT', text: 'hi' })).toBe(1);
    await vi.waitFor(() => expect(results).toHaveLength(1));
    worker.clock = 60;
    worker.host?.update();
    await vi.waitFor(() => expect(snapshots.at(-1)?.ack).toBe(1));
    // Each decoded snapshot is acknowledged: on the next input, or on its own within a tick.
    await vi.waitFor(() =>
      expect(
        worker.received.some(
          (m) =>
            m.type === 'CLIENT' &&
            (m.message.type === 'ACK' ||
              (m.message.type === 'INPUT' && m.message.ackTick !== undefined)),
        ),
      ).toBe(true),
    );
    expect(snapshots.at(-1)?.entities[welcome.entityId]?.player?.displayName).toBe('Solo');
    // The first snapshot carries the exact motion the host sent with it.
    expect(snapshots[0]?.motion).toMatchObject({ grounded: expect.any(Boolean) });
    transport.requestResync();
    await vi.waitFor(() =>
      expect(worker.received.at(-1)).toMatchObject({ type: 'CLIENT', message: { type: 'RESYNC' } }),
    );

    transport.disconnect();
    transport.disconnect(); // idempotent
    expect(worker.received.at(-1)).toEqual({ type: 'STOP', gameId: worker.gameId });
    expect(worker.terminated).toBe(true); // default release
    expect(worker.listeners).toHaveLength(0);
  });

  it('reuses a released worker for the next game and ignores the old game’s messages', async () => {
    const worker = new FakeWorker();
    const released: WorkerPort[] = [];
    const first = new WorkerTransport(worker, options, (w) => released.push(w));
    await first.connect();
    const oldGame = worker.gameId;
    first.disconnect();
    expect(released).toEqual([worker]);
    expect(worker.terminated).toBe(false);

    const second = new WorkerTransport(worker, options, (w) => released.push(w));
    const snapshots: SnapshotMessage[] = [];
    second.onSnapshot((m) => snapshots.push(m));
    await second.connect();
    expect(worker.gameId).not.toBe(oldGame);
    const count = snapshots.length;
    // A late snapshot from the finished game must not leak into the new one.
    const late = new Uint8Array([PROTOCOL_VERSION, 0xff]);
    worker.emit({ type: 'SERVER', gameId: oldGame, message: { type: 'SNAPSHOT', bytes: late } });
    await new Promise((r) => setTimeout(r, 0));
    expect(snapshots).toHaveLength(count);
    second.disconnect();
  });

  it('terminates a worker whose sim failed instead of handing it back (#161)', async () => {
    const worker = new FakeWorker();
    worker.postMessage = (m) => {
      if (m.type === 'START') worker.emit({ type: 'FATAL', gameId: m.gameId, message: 'no wasm' });
    };
    const released: WorkerPort[] = [];
    const transport = new WorkerTransport(worker, options, (w) => released.push(w));
    await expect(transport.connect()).rejects.toMatchObject({ code: 'INTERNAL' });
    transport.disconnect(); // what GameSession.stop does after a failed connect
    expect(released).toEqual([]);
    expect(worker.terminated).toBe(true);

    // A crash mid-game too.
    const crashed = new FakeWorker();
    const game = new WorkerTransport(crashed, options, (w) => released.push(w));
    await game.connect();
    crashed.crash('boom');
    game.disconnect();
    expect(released).toEqual([]);
    expect(crashed.terminated).toBe(true);
  });

  it('in a held batch, a message that throws is reported and the rest are still handled (#406)', async () => {
    const worker = new FakeWorker();
    const transport = new WorkerTransport(worker, options);
    await transport.connect();
    const heard: number[] = [];
    transport.onEvent((m) => {
      if (m.events.length === 2) throw new Error('bad message');
      heard.push(m.events.length);
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // Each message told apart by how many events it carries.
    const events = (count: number) =>
      ({
        type: 'SERVER',
        gameId: worker.gameId,
        message: {
          type: 'EVENTS',
          events: Array.from({ length: count }, () => ({ type: 'PHASE_SYNC', tick: 1 })),
        },
      }) as FromWorker;
    worker.emit({
      type: 'BATCH',
      gameId: worker.gameId,
      messages: [events(1), events(2), events(3)],
    } as FromWorker);
    await vi.waitFor(() => expect(heard).toEqual([1, 3]));
    expect(errors).toHaveBeenCalledTimes(1);
    expect(String(errors.mock.calls[0]?.[0])).toContain('bad message');
    errors.mockRestore();
    transport.disconnect();
  });

  it('rejects connect when the worker fails, and reports later failures as disconnects', async () => {
    const worker = new FakeWorker();
    worker.postMessage = (m) => {
      if (m.type === 'START') worker.emit({ type: 'FATAL', gameId: m.gameId, message: 'no wasm' });
    };
    const transport = new WorkerTransport(worker, options);
    await expect(transport.connect()).rejects.toMatchObject({ code: 'INTERNAL' });

    const drops: unknown[] = [];
    transport.onDisconnect((e) => drops.push(e));
    worker.crash('boom');
    expect(drops).toHaveLength(1);
  });
});
