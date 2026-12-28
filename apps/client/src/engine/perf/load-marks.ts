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
  // The GPU has done the first frame (and what was queued before it), or the wait gave up (#353).
  'gpu-caught-up',
  // The loading screen lets taps through to the game: its melt has started (#353).
  'input-open',
  // Each kind the warm-up frame did not draw has now been drawn once, off screen (#353).
  'pipelines-warm',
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

/** Whether this load has reached `phase` (marks are cleared when a load starts). */
export function hasGameLoadMark(phase: GameLoadPhase): boolean {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByName !== 'function')
    return false;
  return performance.getEntriesByName(PREFIX + phase, 'mark').length > 0;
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
 * Marks of the opening outside the load proper (#412), for the speed test's card: the tap that
 * asked for a game, the look trial built, and the controls given. Not load phases: the loading
 * screen and the load summary don't see them. `can-move` is the first frame that reads input with
 * the loading screen gone. A tap clears the previous game's.
 */
export const OPENING_MARKS = ['tap', 'trial-built', 'controls', 'can-move'] as const;
export type OpeningMark = (typeof OPENING_MARKS)[number];

export function openingMark(name: OpeningMark): void {
  if (typeof performance === 'undefined' || typeof performance.mark !== 'function') return;
  if (name === 'tap') for (const m of OPENING_MARKS) performance.clearMarks(PREFIX + m);
  performance.mark(PREFIX + name);
}

/** The stages the card shows, in this order of naming. */
const STAGE_NAMES: Partial<Record<GameLoadPhase | OpeningMark, string>> = {
  connected: 'connected',
  worldgen: 'world',
  scenery: 'scenery',
  assets: 'files',
  'trial-built': 'trial built',
  'first-frame': 'first frame',
  controls: 'controls',
  'can-move': 'can move',
};

export interface OpeningStage {
  name: string;
  /** ms since the stage before it (the tap, or load-start without one). */
  stepMs: number;
}

/**
 * The latest game's opening as it was marked, as steps in time order from the tap (or from
 * `load-start` when no tap was marked), stages not marked left out, and the total to the last
 * one. Reads the marks only (#412: the speed test's card).
 */
export function gameLoadStages(
  entries: (name: string) => readonly { startTime: number }[] = (name) =>
    typeof performance === 'undefined' ? [] : performance.getEntriesByName(name, 'mark'),
): { stages: OpeningStage[]; totalMs: number; fromTap: boolean } | null {
  const at = (p: string) => entries(PREFIX + p).at(-1)?.startTime;
  const loadStart = at('load-start');
  if (loadStart === undefined) return null;
  const tap = at('tap');
  const fromTap = tap !== undefined && tap <= loadStart;
  const start = fromTap ? tap : loadStart;
  const marked = Object.entries(STAGE_NAMES)
    .map(([p, name]) => ({ name: name!, t: at(p) }))
    // A trial or controls mark from an earlier game is older than this load.
    .filter((m): m is { name: string; t: number } => m.t !== undefined && m.t >= loadStart)
    .sort((a, b) => a.t - b.t);
  let before = start;
  const stages = marked.map((m) => {
    const stage = { name: m.name, stepMs: Math.round(m.t - before) };
    before = m.t;
    return stage;
  });
  return { stages, totalMs: Math.round(before - start), fromTap };
}
