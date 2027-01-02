/**
 * A marker over a thing goes only while Use names exactly that thing (#397, the supervisor's play
 * of 55e5b31f: under a fixed 3 m the guide's marker went although Use, shorter and only when
 * faced, named nothing; for a minute the card said "Go to the cooler" with no marker at all).
 *
 * It comes back the frame Use lets go, as Use's name starts to fade (#397 and playable 13, the
 * supervisor: walking away, a hold of 400 ms left 0.3 to 0.4 s with neither shown). There is no
 * hold of its own: Use's pick is already held steady at the edge of reach (`SWITCH_MARGIN`,
 * `USE_VIEW_HOLD_MS`), and the marker follows it, so the two hand over without a gap.
 */

/** Whether a marker over `key` shows now, given whether Use names it this frame. */
export function markerShown(_key: string, named: boolean, _now = 0): boolean {
  return !named;
}

/** Kept for callers that reset state between games and tests: nothing is held any more. */
export function clearNamedHolds(): void {}
