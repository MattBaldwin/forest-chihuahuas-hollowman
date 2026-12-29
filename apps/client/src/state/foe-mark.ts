/**
 * Where the foe a swing would land on is drawn (#296 round 12 review: the target look sat over
 * empty grass at the screen's centre while the enemy stood lower). The game scene projects the
 * melee assist's chosen foe (just over its head) each frame and publishes the point here; the
 * HUD moves its mark to it without a React render. Display only: which foe it is comes from
 * `meleeAssistTarget`.
 */
export interface FoeMarkPoint {
  /** CSS px on the screen. */
  x: number;
  y: number;
  /** Its foe hidden behind something (#397 blind review): the diamond is dimmed. */
  covered?: boolean;
}

let point: FoeMarkPoint | null = null;
const listeners = new Set<(p: FoeMarkPoint | null) => void>();

/** The game scene: the foe's point this frame, or null for none. Unchanged points cost nothing. */
export function setFoeMark(p: FoeMarkPoint | null): void {
  const same =
    p === point ||
    (p !== null &&
      point !== null &&
      Math.round(p.x) === Math.round(point.x) &&
      Math.round(p.y) === Math.round(point.y) &&
      Boolean(p.covered) === Boolean(point.covered));
  if (same) return;
  point = p && { x: p.x, y: p.y, covered: Boolean(p.covered) };
  for (const l of listeners) l(point);
}

export function foeMark(): FoeMarkPoint | null {
  return point;
}

/** Called with each new point (and at once with the current one); returns the unsubscribe. */
export function onFoeMark(fn: (p: FoeMarkPoint | null) => void): () => void {
  listeners.add(fn);
  fn(point);
  return () => listeners.delete(fn);
}
