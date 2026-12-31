/**
 * User Timing marks for the game scene's load, from "start" to the first rendered frame (#169).
 * They show up in the browser's performance panel, and the production smoke test reads them to
 * report where the time to the HUD goes and to wait for the game to be really running (the
 * `first-frame` mark) instead of sleeping for a fixed time.
 *
 * Mark names are `fch:game:<phase>`. Every load clears the previous game's marks first, so the
 * marks on a page always describe the latest game.
 */
export const GAME_LOAD_PHASES = [
  'load-start',
  'connected',
  'sim-ready',
  'worldgen',
  'scenery',
  'assets',
  'loaded',
  'first-frame',
] as const;

export type GameLoadPhase = (typeof GAME_LOAD_PHASES)[number];

const PREFIX = 'fch:game:';

export function gameLoadMark(phase: GameLoadPhase): void {
  if (typeof performance === 'undefined' || typeof performance.mark !== 'function') return;
  if (phase === 'load-start') {
    for (const p of GAME_LOAD_PHASES) performance.clearMarks(PREFIX + p);
  }
  performance.mark(PREFIX + phase);
}

/** Whether this load has reached `phase` (marks are cleared when a load starts). */
export function hasGameLoadMark(phase: GameLoadPhase): boolean {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByName !== 'function')
    return false;
  return performance.getEntriesByName(PREFIX + phase, 'mark').length > 0;
}
