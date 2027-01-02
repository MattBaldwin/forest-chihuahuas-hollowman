import type { EntityState } from '@fch/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type ClientGameState,
  gameStore,
  publishGameState,
  resetGameState,
} from '../src/state/game-store';
import { selectDownedEntities, selectDownedTick } from '../src/ui/screens/downed/downed-rows';
import { selectPhaseDetail, selectPhaseTitle } from '../src/ui/screens/phase-labels';

/** How often a component selecting `select` would re-render: each change of its value. */
function changes<T>(select: (s: ClientGameState) => T): { readonly count: number; off(): void } {
  let last = select(gameStore.getState());
  let count = 0;
  const off = gameStore.subscribe((s) => {
    const next = select(s);
    if (!Object.is(next, last)) count++;
    last = next;
  });
  return {
    get count() {
      return count;
    },
    off,
  };
}

const ME = 1;
function runner(tick: number, downed = false): EntityState {
  return {
    kind: 'PLAYER',
    transform: { x: tick * 0.25, y: 0, z: 0, yaw: 0 },
    velocity: { x: 5, y: 0, z: 0 },
    player: {
      playerId: 'p1',
      displayName: 'Ana',
      pitch: 0,
      grounded: true,
      movement: 'RUN',
      connected: true,
      ...(downed ? { downed: { bleedOutEndsTick: 2000 } } : {}),
    },
  } as unknown as EntityState;
}

describe('HUD parts that re-render per snapshot (#393, React #185)', () => {
  afterEach(() => resetGameState());

  it('the clock card changes once a second, not on every snapshot', () => {
    publishGameState({
      localEntityId: ME,
      tick: 0,
      phase: 'DAY',
      phaseClock: { phase: 'DAY', day: 3, startedAtMs: 0, endsAtMs: 300_000, days: 10 },
    });
    const title = changes(selectPhaseTitle);
    const detail = changes(selectPhaseDetail);
    // 5 s of snapshots at 20 a second: the countdown text changes 5 times, the title never.
    for (let tick = 1; tick <= 100; tick++) publishGameState({ tick });
    expect(title.count).toBe(0);
    expect(detail.count).toBeLessThanOrEqual(5);
    title.off();
    detail.off();
  });

  it('the downed overlay hears nothing while nobody is down, and follows once someone is', () => {
    publishGameState({ localEntityId: ME, tick: 0, entities: { [ME]: runner(0) } });
    const tick = changes(selectDownedTick);
    const entities = changes(selectDownedEntities);
    for (let t = 1; t <= 100; t++) publishGameState({ tick: t, entities: { [ME]: runner(t) } });
    expect([tick.count, entities.count]).toEqual([0, 0]);
    // Down: the card's clock and the rows follow every snapshot again.
    for (let t = 101; t <= 110; t++) {
      publishGameState({ tick: t, entities: { [ME]: runner(t, true) } });
    }
    expect(tick.count).toBe(10);
    expect(entities.count).toBe(10);
    tick.off();
    entities.off();
  });
});
