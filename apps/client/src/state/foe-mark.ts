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
  /** At the picture's edge, its foe beside or past it (#484): which side of the picture. */
  edge?: -1 | 1;
  /** No blow would land on them as they stand: the mark says only where they are. */
  astray?: boolean;
}

/** How near the picture's side (CSS px) a head is cut, and how far in from it the mark stands. */
const CUT = 16;
const FROM_THE_SIDE = 20;
/** It stays between the cards at the top and the controls at the bottom (shares of the height). */
const HIGHEST = 0.25;
const LOWEST = 0.5;

/**
 * The mark for a foe whose head is at (x, y) in the picture (NDC; `behind`: behind the camera), if that
 * is at its side or past it: at the side, pointing out to them. Else null.
 */
export function edgeMark(
  x: number,
  y: number,
  behind: boolean,
  width: number,
  height: number,
  lands: boolean,
): FoeMarkPoint | null {
  const px = ((x + 1) / 2) * width;
  if (!behind && px > CUT && px < width - CUT) return null;
  // Behind the camera everything is the other way round.
  const edge = x < 0 === behind ? 1 : -1;
  const py = behind ? (HIGHEST + LOWEST) / 2 : (1 - y) / 2;
  return {
    x: edge > 0 ? width - FROM_THE_SIDE : FROM_THE_SIDE,
    y: Math.min(LOWEST, Math.max(HIGHEST, py)) * height,
    edge,
    astray: !lands,
  };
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
      p.edge === point.edge &&
      Boolean(p.astray) === Boolean(point.astray));
  if (same) return;
  point = p && { x: p.x, y: p.y, covered: Boolean(p.covered), edge: p.edge, astray: p.astray };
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
