import { SERVER_TICK_HZ, type ServerMessage } from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BREATH_MS, pauseInBackground } from '../src/net/background-pause';
import { LocalGameHost } from '../src/net/local-host';
import type { FromWorker } from '../src/net/worker/messages';
import {
  HOLD_AFTER_MAX_MS,
  HOLD_AFTER_MS,
  HeldOutbox,
  STALL_AFTER_MS,
} from '../src/net/worker/outbox';
import {
  batchGameState,
  bindSessionControls,
  changedSlices,
  gameStateNow,
  gameStore,
  onGameEvents,
  pauseReasonsNow,
  publishEvents,
  publishGameState,
  requestPause,
  resetGameState,
  setPauseReason,
} from '../src/state/game-store';

/** A single-player session's pause, recorded. */
function singlePlayer() {
  const calls: boolean[] = [];
  bindSessionControls({
    setPaused: (paused) => {
      calls.push(paused);
      return paused;
    },
  });
  return calls;
}

afterEach(() => {
  bindSessionControls(null);
  resetGameState();
  vi.useRealTimers();
});

describe('pause reasons (#406)', () => {
  it('the game is paused while any reason holds; lifting one never lifts another', () => {
    singlePlayer();
    expect(requestPause(true)).toBe(true); // the bag
    expect(setPauseReason('HIDDEN', true)).toBe(true);
    // Coming back does not close the player's own pause.
    expect(setPauseReason('HIDDEN', false)).toBe(true);
    expect(gameStore.getState().paused).toBe(true);
    expect(setPauseReason('MENU', true)).toBe(true);
    expect(requestPause(false)).toBe(true); // the menu still holds it
    expect(setPauseReason('MENU', false)).toBe(false);
    expect(gameStore.getState().paused).toBe(false);
  });

  it('multiplayer never pauses, and a new game starts with no reasons', () => {
    bindSessionControls({ setPaused: () => false });
    expect(setPauseReason('HIDDEN', true)).toBe(false);
    expect(gameStore.getState().paused).toBe(false);
    bindSessionControls(null);
    expect(pauseReasonsNow()).toEqual([]);
  });
});

/** A document and window whose page visibility the test sets. */
function page() {
  const doc = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState };
  doc.visibilityState = 'visible';
  const win = new EventTarget();
  const set = (state: DocumentVisibilityState) => {
    doc.visibilityState = state;
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  return { doc: doc as unknown as Document, win: win as unknown as Window, set, raw: win };
}

describe('single player in the background (#406)', () => {
  beforeEach(() => vi.useFakeTimers());

  it('pauses when hidden, and after coming back holds a breath before the world moves', () => {
    const calls = singlePlayer();
    const p = page();
    const off = pauseInBackground(p.doc, p.win);
    p.set('hidden');
    expect(gameStore.getState().paused).toBe(true);
    p.set('visible');
    expect(gameStore.getState().paused).toBe(true);
    expect(pauseReasonsNow()).toEqual(['BREATH']);
    vi.advanceTimersByTime(BREATH_MS - 1);
    expect(gameStore.getState().paused).toBe(true);
    vi.advanceTimersByTime(1);
    expect(gameStore.getState().paused).toBe(false);
    // Never a moment unpaused between hidden and the breath: paused once, resumed once (repeats
    // of the same value are ignored by the session).
    const changes = calls.filter((c, i) => c !== (i === 0 ? false : calls[i - 1]));
    expect(changes).toEqual([true, false]);
    off();
  });

  it('pagehide pauses too; pageshow comes back', () => {
    singlePlayer();
    const p = page();
    const off = pauseInBackground(p.doc, p.win);
    p.raw.dispatchEvent(new Event('pagehide'));
    expect(pauseReasonsNow()).toEqual(['HIDDEN']);
    p.raw.dispatchEvent(new Event('pageshow'));
    vi.advanceTimersByTime(BREATH_MS);
    expect(gameStore.getState().paused).toBe(false);
    off();
  });

  it("coming back keeps the player's own pause", () => {
    singlePlayer();
    const p = page();
    const off = pauseInBackground(p.doc, p.win);
    requestPause(true);
    p.set('hidden');
    p.set('visible');
    vi.advanceTimersByTime(BREATH_MS * 2);
    expect(gameStore.getState().paused).toBe(true);
    expect(pauseReasonsNow()).toEqual(['PANEL']);
    off();
  });

  it('hidden again during the breath stays paused; uninstalling lifts only its own reasons', () => {
    singlePlayer();
    const p = page();
    const off = pauseInBackground(p.doc, p.win);
    p.set('hidden');
    p.set('visible');
    p.set('hidden');
    vi.advanceTimersByTime(BREATH_MS * 2);
    expect(pauseReasonsNow()).toEqual(['HIDDEN']);
    requestPause(true);
    off();
    expect(pauseReasonsNow()).toEqual(['PANEL']);
  });
});

describe('a stalled page (#406)', () => {
  it('holds the worker messages while the page is silent and sends them as one batch', () => {
    let now = 0;
    const posted: FromWorker[] = [];
    const out = new HeldOutbox(
      (m) => posted.push(m),
      () => now,
    );
    const perf = (n: number): FromWorker => ({
      type: 'SERVER',
      gameId: 7,
      message: { type: 'INTENT_RESULT', requestId: n, ok: true },
    });
    out.send(perf(1)); // no sign of life yet: nothing is held
    out.alive();
    now = HOLD_AFTER_MS;
    out.send(perf(2));
    now = HOLD_AFTER_MS + 1;
    out.send(perf(3));
    out.send(perf(4));
    expect(posted).toHaveLength(2);
    out.alive();
    expect(posted).toHaveLength(3);
    expect(posted[2]).toEqual({ type: 'BATCH', gameId: 7, messages: [perf(3), perf(4)] });
    out.send(perf(5));
    expect(posted.at(-1)).toEqual(perf(5));
  });

  it('a slow but steady page (110-150 ms frames) is never held; a stall still is', () => {
    let now = 0;
    const posted: FromWorker[] = [];
    const out = new HeldOutbox(
      (m) => posted.push(m),
      () => now,
    );
    const msg = (n: number): FromWorker => ({
      type: 'SERVER',
      gameId: 7,
      message: { type: 'INTENT_RESULT', requestId: n, ok: true },
    });
    // A slow phone: one sign of life per frame, 110-150 ms apart; snapshots every 50 ms between.
    const frames = [110, 150, 130, 140, 120, 150, 110, 145, 135, 150, 125, 140];
    out.alive();
    let n = 0;
    for (const frame of frames) {
      for (let t = 50; t <= frame; t += 50) {
        now += 50;
        out.send(msg(++n));
      }
      now += frame % 50;
      out.alive();
    }
    expect(posted.filter((m) => m.type === 'BATCH')).toEqual([]);
    expect(posted).toHaveLength(n);
    expect(out.holdAfter).toBe(300);
    // A real stall is still held, and the wait never grows past its cap.
    now += HOLD_AFTER_MAX_MS + 1;
    out.send(msg(++n));
    expect(posted).toHaveLength(n - 1);
    out.alive();
    expect(posted.at(-1)).toEqual({ type: 'BATCH', gameId: 7, messages: [msg(n)] });
    expect(out.holdAfter).toBe(HOLD_AFTER_MAX_MS);
  });

  it('the world stops after a second without a sign of life and goes on, nothing caught up', async () => {
    let now = 0;
    const sent: ServerMessage[] = [];
    const host = new LocalGameHost(
      { seed: 'test', displayName: 'Solo', staticWorld: testStaticWorld(), bots: 0 },
      (m) => sent.push(m),
      () => now,
    );
    await host.start(simModule, false);
    const ticks = () => sent.filter((m) => m.type === 'SNAPSHOT').length;
    const step = 1000 / SERVER_TICK_HZ;
    host.alive();
    // A second of silence runs on; past it, nothing moves however long the page is gone.
    for (let t = 0; t < 4000; t += step / 2) {
      now += step / 2;
      host.update();
    }
    const silent = ticks();
    expect(silent).toBeGreaterThanOrEqual((STALL_AFTER_MS / 1000) * SERVER_TICK_HZ - 1);
    expect(silent).toBeLessThanOrEqual((STALL_AFTER_MS / 1000) * SERVER_TICK_HZ + 2);
    // Back: it goes on from there, one step at a time.
    host.alive();
    now += step;
    host.update();
    expect(ticks()).toBe(silent + 1);
    host.stop();
  });
});

describe('one publish for a backlog (#406)', () => {
  it('a batch reaches the store as one write; event listeners still hear every batch', () => {
    let writes = 0;
    const off = gameStore.subscribe(() => writes++);
    const heard: number[] = [];
    const offEvents = onGameEvents((events) => heard.push(events.length));
    batchGameState(() => {
      for (let tick = 1; tick <= 20; tick++) {
        publishGameState({ tick });
        publishEvents([{ type: 'PHASE_SYNC', tick, phase: 'DAY' } as never]);
      }
    });
    off();
    offEvents();
    expect(writes).toBe(1);
    expect(gameStore.getState().tick).toBe(20);
    expect(gameStore.getState().recentEvents.length).toBeGreaterThanOrEqual(1);
    expect(heard).toHaveLength(20);
  });

  it('the state now includes the open batch, the same object between writes', () => {
    resetGameState();
    expect(gameStateNow()).toBe(gameStore.getState());
    batchGameState(() => {
      publishGameState({ tick: 7 });
      const a = gameStateNow();
      expect(a.tick).toBe(7);
      expect(gameStore.getState().tick).not.toBe(7);
      // Nothing written since: React would see the same object.
      expect(gameStateNow()).toBe(a);
      publishGameState({ tick: 8 });
      expect(gameStateNow()).not.toBe(a);
      expect(gameStateNow().tick).toBe(8);
    });
    expect(gameStateNow()).toBe(gameStore.getState());
    expect(gameStore.getState().tick).toBe(8);
  });

  it('changed slices are found against the open batch: a value put back is put back', () => {
    resetGameState();
    const before = gameStore.getState().entities;
    const other = { ...before };
    // Snapshot one changes the entities; snapshot two, in the same backlog, has the old ones
    // again. Against the store alone, the second looked unchanged and was dropped.
    batchGameState(() => {
      publishGameState(changedSlices(gameStateNow(), { entities: other }));
      publishGameState(changedSlices(gameStateNow(), { entities: before }));
    });
    expect(gameStore.getState().entities).toBe(before);
  });

  it('an entity added and acting in one batch: its listener finds it in the store', () => {
    resetGameState();
    const found: boolean[] = [];
    let writesBefore = 0;
    const offStore = gameStore.subscribe(() => writesBefore++);
    const off = onGameEvents(() => {
      found.push(gameStore.getState().entities[42] !== undefined);
    });
    batchGameState(() => {
      publishGameState({ entities: { 42: { id: 42 } as never } });
      publishEvents([{ type: 'PHASE_SYNC', tick: 1, phase: 'DAY', entityId: 42 } as never]);
      // Not yet: the listener hears it once the batch is in the store.
      expect(found).toEqual([]);
    });
    off();
    offStore();
    expect(found).toEqual([true]);
    expect(writesBefore).toBe(1);
  });

  it('outside a batch, event listeners hear at once, as before', () => {
    const heard: number[] = [];
    const off = onGameEvents((e) => heard.push(e.length));
    publishEvents([{ type: 'PHASE_SYNC', tick: 1, phase: 'DAY' } as never]);
    off();
    expect(heard).toEqual([1]);
  });
});
