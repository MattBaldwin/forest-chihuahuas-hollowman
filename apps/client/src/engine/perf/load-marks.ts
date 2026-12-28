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
const listeners = new Set<(phase: GameLoadPhase) => void>();

export function gameLoadMark(phase: GameLoadPhase): void {
  for (const listener of listeners) listener(phase);
  if (typeof performance === 'undefined' || typeof performance.mark !== 'function') return;
  if (phase === 'load-start') {
    for (const p of GAME_LOAD_PHASES) performance.clearMarks(PREFIX + p);
  }
  performance.mark(PREFIX + phase);
}

/**
 * Tells `listener` of each mark as it is made, so the loading screen can show real progress
 * (#353). Returns the way to stop.
 */
export function onGameLoadMark(listener: (phase: GameLoadPhase) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * The latest game's opening as it was marked: each phase's time from `load-start` (ms, rounded),
 * in order, those not marked left out. Reads the marks only (#412: the speed test's card).
 */
export function gameLoadStages(
  entries: (name: string) => readonly { startTime: number }[] = (name) =>
    typeof performance === 'undefined' ? [] : performance.getEntriesByName(name, 'mark'),
): { phase: GameLoadPhase; ms: number }[] {
  const at = (p: GameLoadPhase) => entries(PREFIX + p).at(-1)?.startTime;
  const start = at('load-start');
  if (start === undefined) return [];
  return GAME_LOAD_PHASES.flatMap((phase) => {
    const t = at(phase);
    return t === undefined ? [] : [{ phase, ms: Math.round(t - start) }];
  });
}
