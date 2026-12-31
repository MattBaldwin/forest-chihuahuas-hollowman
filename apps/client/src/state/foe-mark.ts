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
  /** Lifted over the player's own figure (#397 G): its stem down toward the foe, px. */
  stem?: number;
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
      Boolean(p.covered) === Boolean(point.covered) &&
      Math.round(p.stem ?? 0) === Math.round(point.stem ?? 0));
  if (same) return;
  point = p && { x: p.x, y: p.y, covered: Boolean(p.covered), ...(p.stem ? { stem: p.stem } : {}) };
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

/*
 * Whether the diamond is drawn this moment (#397, the supervisor: ATTACK gold and the diamond
 * over an enemy come from ONE condition; no diamond, ATTACK white). `FoeMark` decides it (its
 * foe, and not lost under a HUD card) and publishes it here; the Attack button reads it.
 */
let shown = false;
const shownListeners = new Set<() => void>();

/** `FoeMark`: the diamond drawn or not. */
export function setFoeMarkShown(on: boolean): void {
  if (on === shown) return;
  shown = on;
  for (const l of shownListeners) l();
}

export const foeMarkShown = (): boolean => shown;

export function onFoeMarkShown(fn: () => void): () => void {
  shownListeners.add(fn);
  return () => shownListeners.delete(fn);
}
