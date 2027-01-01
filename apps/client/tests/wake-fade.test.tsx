import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { EntityState, SimEvent } from '@fch/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gameStore, publishEvents, resetGameState } from '../src/state/game-store';
import { DownedOverlay } from '../src/ui/screens/downed/DownedOverlay';
import { CLOSES, OPENS, SHUT } from '../src/ui/screens/downed/WakeFade';
import { tinyDom, type TinyNode } from './fixtures/tiny-dom';

const ME = 7;
const me = (bleedOutEndsTick?: number): EntityState => ({
  kind: 'PLAYER',
  transform: { x: 1, y: 0, z: -1, yaw: 0 },
  player: {
    playerId: 'me',
    displayName: 'Me',
    pitch: 0,
    grounded: true,
    movement: 'IDLE',
    connected: true,
    appearance: undefined as never,
    ...(bleedOutEndsTick === undefined ? {} : { downed: { bleedOutEndsTick, alone: true } }),
  },
});
const WOKE = {
  type: 'PLAYER_RESPAWNED',
  tick: 100,
  entityId: ME,
  reason: 'BLED_OUT',
  packId: 40,
  x: 1,
  y: 0,
  z: -1,
} as unknown as SimEvent;

afterEach(() => {
  resetGameState();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * Waking takes the card and the red edge away and puts another card up. Were `WakeFade` made anew by
 * that, it would forget that the player woke, and the black would open on the camera's jump. So it is
 * the overlay itself that is mounted here, whatever it returns before and after.
 */
describe('the black over waking at camp (#326)', () => {
  it.each([
    ['the news of it first, as the server sends them', true],
    ['the player up first, the news in the same moment', false],
  ])('stays shut while the overlay changes round it: %s', (_, newsFirst) => {
    const { root, frame } = tinyDom();
    const at = (tick: number, ends?: number) =>
      gameStore.setState({
        localEntityId: ME,
        localPlayerId: 'me',
        mode: 'SINGLE_PLAYER',
        tick,
        entities: { [ME]: me(ends) },
      });
    const black = (): TinyNode | null => root.byTestId('wake-fade');
    const dark = () => Number(black()?.style.opacity ?? 0);
    at(0, 100);
    const mounted = createRoot(root as unknown as Element);
    act(() => mounted.render(<DownedOverlay />));
    expect(black()).toBeNull();
    act(() => at(98, 100));
    act(() => frame(CLOSES * 1000));
    expect(dark()).toBe(1);

    const wakes = [() => publishEvents([WOKE]), () => at(101)];
    for (const go of newsFirst ? wakes : wakes.reverse()) act(go);
    // Shut for its whole time, by every frame of it.
    for (let ms = 0; ms < SHUT * 1000 - 20; ms += 20) {
      act(() => frame(20));
      expect(dark(), `${ms} ms after waking`).toBe(1);
    }
    act(() => frame(20 + (OPENS / 2) * 1000));
    expect(dark()).toBeGreaterThan(0.3);
    expect(dark()).toBeLessThan(0.7);
    act(() => frame(OPENS * 1000));
    expect(black()).toBeNull();
    act(() => mounted.unmount());
  });
});
