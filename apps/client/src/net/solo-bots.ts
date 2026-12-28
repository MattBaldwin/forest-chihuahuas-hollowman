import { MAX_PLAYERS } from '@fch/protocol';
import { DEBUG_HANDLES } from '../debug';
import { benchModeFromSearch } from '../engine/perf/bench-url';

/** The `?bots=` count for opting in to the full scripted crowd: every other player slot. */
export const ALL_BOTS = MAX_PLAYERS - 1;

/**
 * How many scripted test bots single player adds (#261). None in real play: strangers in the
 * player's own clothes wandering the forest with flashlights read as a bug, and break the
 * isolation the horror depends on.
 * - The benchmark (`?bench=`) always runs its fixed load, the local player and `ALL_BOTS` bots
 *   (#156), in every build (Settings → Run benchmark too), so its numbers stay comparable.
 * - Otherwise `?bots=N` (0 to `ALL_BOTS`) opts in, honoured only where the other test switches
 *   are: dev and end-to-end builds (`DEBUG_HANDLES`) and `VITE_TEST_KIT=on` builds (the Pages
 *   preview). Anything else is none.
 * The sparring ground (`?spar=1`) brings its own fighters and no bots (`create-transport.ts`).
 */
export function soloBots(
  search: string,
  allowed = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on',
): number {
  // Not the speed test (#412): it measures single player as it is.
  const bench = benchModeFromSearch(search);
  if (bench === 'path' || bench === 'views') return ALL_BOTS;
  if (!allowed) return 0;
  const value = new URLSearchParams(search).get('bots');
  if (value === null || !/^\d+$/.test(value)) return 0;
  return Math.min(Number(value), ALL_BOTS);
}
