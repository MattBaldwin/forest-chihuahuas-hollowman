import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import {
  attachTouchSink,
  releaseTouchInput,
  type TouchAction,
  type TouchSink,
} from '../src/input/touch/touch-bridge';
import { callEach, guardListeners } from '../src/state/guarded-listeners';
import { gameStore, onGameEvents, publishEvents } from '../src/state/game-store';
import {
  MAX_FAILURES,
  MAX_RETRY_MS,
  RETRY_MS,
  failureReport,
  retryDelay,
} from '../src/ui/hud-boundary';

afterEach(() => vi.restoreAllMocks());

describe('HUD part retries (#404)', () => {
  it('an ordinary part is tried again a few times, then stays off: it never loops', () => {
    expect(retryDelay(1, false)).toBe(RETRY_MS);
    expect(retryDelay(MAX_FAILURES - 1, false)).toBe(RETRY_MS);
    expect(retryDelay(MAX_FAILURES, false)).toBeNull();
    expect(retryDelay(MAX_FAILURES + 5, false)).toBeNull();
  });

  it('the touch controls always try again, waiting longer each time up to a cap', () => {
    const waits = Array.from({ length: 12 }, (_, i) => retryDelay(i + 1, true));
    expect(waits.every((w) => w !== null && w > 0)).toBe(true);
    expect(waits[0]).toBe(RETRY_MS);
    for (let i = 1; i < waits.length; i++) expect(waits[i]!).toBeGreaterThanOrEqual(waits[i - 1]!);
    expect(Math.max(...(waits as number[]))).toBe(MAX_RETRY_MS);
  });

  it('logs the part, the message and both stacks, nothing else', () => {
    const r = failureReport('xp', new Error('boom'), '\n    at XpHud');
    expect(Object.keys(r).sort()).toEqual(['componentStack', 'message', 'part', 'stack']);
    expect(r).toMatchObject({ part: 'xp', message: 'boom', componentStack: '\n    at XpHud' });
    expect(failureReport('x', 'not an error').message).toBe('not an error');
  });
});

describe('store listeners (#404)', () => {
  it('a throwing listener does not stop the ones after it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const store = guardListeners(
      createStore(() => ({ n: 0 })),
      'test',
    );
    const seen: string[] = [];
    store.subscribe(() => seen.push('a'));
    store.subscribe(() => {
      throw new Error('broken');
    });
    store.subscribe((s) => seen.push(`c${s.n}`));
    expect(() => store.setState({ n: 1 })).not.toThrow();
    expect(seen).toEqual(['a', 'c1']);
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it('unsubscribing a guarded listener still works', () => {
    const store = guardListeners(
      createStore(() => ({ n: 0 })),
      'test',
    );
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.setState({ n: 1 });
    off();
    store.setState({ n: 2 });
    expect(calls).toBe(1);
  });

  it('callEach runs every listener even when one throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const got: number[] = [];
    const listeners = [
      (n: number) => got.push(n),
      () => {
        throw new Error('x');
      },
      (n: number) => got.push(n * 10),
    ];
    callEach('test', listeners, 2);
    expect(got).toEqual([2, 20]);
  });

  it('the game store and its event listeners are guarded: publishing finishes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const after: string[] = [];
    const offA = gameStore.subscribe(() => {
      throw new Error('store listener');
    });
    const offB = gameStore.subscribe(() => after.push('store'));
    const offC = onGameEvents(() => {
      throw new Error('event listener');
    });
    const offD = onGameEvents(() => after.push('events'));
    try {
      expect(() =>
        publishEvents([{ type: 'ENEMY_ALERTED', tick: 1, entityId: 2, targetId: 3, alerted: [] }]),
      ).not.toThrow();
      expect(after).toContain('store');
      expect(after).toContain('events');
    } finally {
      offA();
      offB();
      offC();
      offD();
    }
  });
});

describe('touch release on failure (#404)', () => {
  it('puts the stick at rest and lifts every held button, leaving crouch as it is', () => {
    const calls: [string, ...unknown[]][] = [];
    const sink: TouchSink = {
      setTouchMove: (x, y, sprint) => calls.push(['move', x, y, sprint]),
      touchLook: () => {},
      touchAction: (a: TouchAction, down) => calls.push(['action', a, down]),
      isHeld: () => false,
    };
    const detach = attachTouchSink(sink);
    try {
      releaseTouchInput();
    } finally {
      detach();
    }
    expect(calls[0]).toEqual(['move', 0, 0, false]);
    const lifted = calls.slice(1);
    expect(lifted.every(([, , down]) => down === false)).toBe(true);
    expect(lifted.map(([, a]) => a)).toContain('block');
    expect(lifted.map(([, a]) => a)).not.toContain('crouch');
    // Without a game there is nothing to release.
    expect(() => releaseTouchInput()).not.toThrow();
  });
});
