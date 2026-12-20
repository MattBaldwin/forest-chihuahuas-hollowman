import {
  DEFAULT_APPEARANCE,
  PROTOCOL_VERSION,
  type EntityState,
  type EventsMessage,
  type IntentResultMessage,
  type LobbyMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { Emitter } from '../src/net/emitter';
import { EntityMirror } from '../src/net/entity-mirror';
import { GameSession } from '../src/net/game-session';
import { share, sameValue } from '../src/net/structural-share';
import type { ConnectionChange, GameTransport, TransportError } from '../src/net/transport';
import {
  type ClientGameState,
  gameStore,
  resetGameState,
  selectLocalPlayer,
  selectPlayerCount,
} from '../src/state/game-store';

const LOCAL = 1;

function player(id: number, opts: { x?: number; stamina?: number; equip?: string } = {}) {
  const e: EntityState = {
    kind: 'PLAYER',
    transform: { x: opts.x ?? id, y: 0, z: 0, yaw: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    player: {
      playerId: `p${id}`,
      displayName: `P${id}`,
      pitch: 0,
      grounded: true,
      movement: 'IDLE',
      connected: true,
      appearance: DEFAULT_APPEARANCE,
      stamina: opts.stamina ?? 100,
      equipment: { HEAD: opts.equip ?? 'item.cap' },
    },
  };
  return e;
}

/** Snapshots arrive as freshly decoded objects every tick, equal or not. */
function snap(tick: number, entities: Record<number, EntityState>): SnapshotMessage {
  return {
    type: 'SNAPSHOT',
    tick,
    timeMs: tick * 50,
    phase: 'NIGHT',
    baseTick: null,
    ack: 0,
    entities: structuredClone(entities),
    removed: [],
  };
}

class Transport implements GameTransport {
  readonly snapshots = new Emitter<SnapshotMessage>();
  private readonly none = new Emitter<never>();
  welcome: WelcomeMessage = {
    type: 'WELCOME',
    protocolVersion: PROTOCOL_VERSION,
    playerId: 'p1',
    entityId: LOCAL,
    mode: 'SINGLE_PLAYER',
    code: null,
    seed: 's',
    tick: 0,
  };
  connect = async () => this.welcome;
  sendInput() {}
  sendIntent() {
    return 0;
  }
  onSnapshot = (h: (m: SnapshotMessage) => void) => this.snapshots.on(h);
  onEvent = (h: (m: EventsMessage) => void) => this.none.on(h as never);
  onIntentResult = (h: (m: IntentResultMessage) => void) => this.none.on(h as never);
  onConnectionChange = (h: (c: ConnectionChange) => void) => this.none.on(h as never);
  onLobby = (h: (m: LobbyMessage) => void) => this.none.on(h as never);
  onDisconnect = (h: (e: TransportError) => void) => this.none.on(h as never);
  disconnect() {}
}

/**
 * Counts the renders a component using `useGameState(selector)` would make. `useStore` reads the
 * selector through `useSyncExternalStore`, which re-renders exactly when the selected value
 * changes by `Object.is` after a store update; this applies the same rule to every update.
 */
function renderCounter<T>(selector: (s: ClientGameState) => T) {
  let value = selector(gameStore.getState());
  let renders = 0;
  const off = gameStore.subscribe((s) => {
    const next = selector(s);
    if (!Object.is(next, value)) {
      value = next;
      renders++;
    }
  });
  return {
    get renders() {
      return renders;
    },
    off,
  };
}

describe('store churn (#157)', () => {
  afterEach(() => resetGameState());

  it('re-renders a stamina / equipment HUD only when those values change', async () => {
    const transport = new Transport();
    const session = new GameSession(transport, { interpolationDelayMs: 100, now: () => 0 });
    await session.start();
    const world = (tick: number, local: Parameters<typeof player>[1] = {}) => {
      const entities: Record<number, EntityState> = { [LOCAL]: player(LOCAL, local) };
      for (let id = 2; id <= 10; id++) entities[id] = player(id, { x: id + tick * 0.1 });
      return entities;
    };
    transport.snapshots.emit(snap(1, world(1)));

    let updates = 0;
    const offUpdates = gameStore.subscribe(() => updates++);
    const stamina = renderCounter((s) => selectLocalPlayer(s)?.player?.stamina);
    const equipment = renderCounter((s) => selectLocalPlayer(s)?.player?.equipment);
    const me = renderCounter(selectLocalPlayer);
    const count = renderCounter(selectPlayerCount);
    const phase = renderCounter((s) => s.phase);

    // 100 ticks: everyone else moves, the local player stands still.
    for (let tick = 2; tick <= 101; tick++) transport.snapshots.emit(snap(tick, world(tick)));
    expect(updates).toBe(100); // `tick` changes every snapshot
    expect([stamina.renders, equipment.renders, me.renders, count.renders, phase.renders]).toEqual([
      0, 0, 0, 0, 0,
    ]);

    // Stamina drops: the stamina HUD re-renders once; equipment does not.
    transport.snapshots.emit(snap(102, world(102, { stamina: 80 })));
    transport.snapshots.emit(snap(103, world(103, { stamina: 80 })));
    expect([stamina.renders, equipment.renders]).toEqual([1, 0]);

    // New equipment: the equipment slice re-renders once; stamina does not.
    transport.snapshots.emit(snap(104, world(104, { stamina: 80, equip: 'item.hood' })));
    transport.snapshots.emit(snap(105, world(105, { stamina: 80, equip: 'item.hood' })));
    expect([stamina.renders, equipment.renders]).toEqual([1, 1]);
    expect(selectLocalPlayer(gameStore.getState())?.player?.equipment).toEqual({
      HEAD: 'item.hood',
    });

    for (const c of [stamina, equipment, me, count, phase]) c.off();
    offUpdates();
    session.stop();
  });

  it('keeps the entity record while nothing changes', () => {
    const mirror = new EntityMirror();
    mirror.apply(snap(1, { 1: player(1), 2: player(2) }));
    const first = mirror.toRecord();
    mirror.apply(snap(2, { 1: player(1), 2: player(2) }));
    expect(mirror.toRecord()).toBe(first);
    mirror.apply(snap(3, { 1: player(1), 2: player(2, { x: 9 }) }));
    const moved = mirror.toRecord();
    expect(moved).not.toBe(first);
    expect(moved[1]).toBe(first[1]); // unchanged entity: same object
    expect(moved[2]!.player).toBe(first[2]!.player); // unchanged component: same object
    expect(moved[2]!.transform!.x).toBe(9);
  });
});

describe('structural sharing', () => {
  it('compares plain data deeply', () => {
    expect(sameValue({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(sameValue({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe(false);
    expect(sameValue({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(sameValue([1], { 0: 1 })).toBe(false);
    expect(sameValue(NaN, NaN)).toBe(true);
  });

  it('reuses equal parts and the whole when nothing changed', () => {
    const prev = { a: { x: 1 }, b: [1, 2], c: 'k' };
    expect(share(prev, structuredClone(prev))).toBe(prev);
    const next = share(prev, { a: { x: 2 }, b: [1, 2], c: 'k' });
    expect(next).not.toBe(prev);
    expect(next.b).toBe(prev.b);
    expect(next.a).toEqual({ x: 2 });
    const fewer: { a: { x: number }; b: number[]; c?: string } = { a: { x: 1 }, b: [1, 2] };
    expect(share<typeof fewer>(prev, fewer)).toEqual({ a: { x: 1 }, b: [1, 2] });
    expect(share(undefined, prev)).toBe(prev);
    expect(share([1, 2], [1, 2, 3])).toEqual([1, 2, 3]);
  });
});
