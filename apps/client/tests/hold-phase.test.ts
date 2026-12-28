import { describe, expect, it, afterEach } from 'vitest';
import {
  gameStore,
  holdPhaseForCaptures,
  publishEvents,
  publishGameState,
  resetGameState,
} from '../src/state/game-store';

describe('holding the phase for review captures (#393, React #185)', () => {
  afterEach(() => {
    holdPhaseForCaptures(null);
    resetGameState();
  });

  it('shows the held phase with one store write per publish, never one from a listener', () => {
    publishGameState({ tick: 100, phase: 'DAY' });
    holdPhaseForCaptures('NIGHT');
    expect(gameStore.getState().phase).toBe('NIGHT');
    expect(gameStore.getState().phaseClock).toMatchObject({ phase: 'NIGHT', day: 3, days: 10 });
    const clock = gameStore.getState().phaseClock;
    // The capture scripts used to answer every write that disagreed with another write, from
    // inside the subscription: here a listener only counts, and the held phase still shows.
    let writes = 0;
    let nested = 0;
    let inside = false;
    const off = gameStore.subscribe(() => {
      if (inside) nested++;
      inside = true;
      writes++;
      inside = false;
    });
    for (let tick = 101; tick <= 400; tick++) publishGameState({ tick, phase: 'DAY' });
    publishEvents([
      {
        type: 'PHASE_SYNC',
        phase: 'DUSK',
        day: 1,
        startedAtMs: 0,
        endsAtMs: 60_000,
        days: 10,
      } as never,
    ]);
    expect(writes).toBe(301);
    expect(nested).toBe(0);
    expect(gameStore.getState().phase).toBe('NIGHT');
    expect(gameStore.getState().phaseClock).toBe(clock);
    off();
    // Released: the authority's phase shows again at its next publish.
    holdPhaseForCaptures(null);
    publishGameState({ tick: 401, phase: 'DUSK' });
    expect(gameStore.getState().phase).toBe('DUSK');
  });
});
