/**
 * A marker over a thing goes only while Use names exactly that thing (#397, the supervisor's play
 * of 55e5b31f: under a fixed 3 m the guide's marker went although Use, shorter and only when
 * faced, named nothing; for a minute the card said "Go to the cooler" with no marker at all).
 * After Use stops naming it, the marker waits `NAMED_HOLD_MS` before it comes back, so at the
 * edge of reach, where Use comes and goes, the two do not flicker in turn.
 */
export const NAMED_HOLD_MS = 400;

/** Last time Use named each thing, by key. */
const lastNamed = new Map<string, number>();

/** Whether a marker over `key` shows now, given whether Use names it this frame. */
export function markerShown(key: string, named: boolean, now = performance.now()): boolean {
  if (named) {
    lastNamed.set(key, now);
    return false;
  }
  const last = lastNamed.get(key);
  if (last === undefined) return true;
  if (now - last >= NAMED_HOLD_MS) {
    lastNamed.delete(key);
    return true;
  }
  return false;
}

/** Forget every hold (a new game, tests). */
export function clearNamedHolds(): void {
  lastNamed.clear();
}
