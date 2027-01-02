/**
 * Where the local player's whole body is drawn on screen (CSS px), from its bones: standing,
 * falling, lying or getting up (#397 follow-up, the supervisor's fall films: "You're down" hid
 * the lower half of the body through the whole fall, and "You woke at camp" the get-up sideways).
 * The scene measures it each frame while a card asks for it (`wantOwnBody`); the cards keep off
 * it. A plain value read on demand, like `player-screen.ts`: nobody re-renders on it.
 */
import type { ScreenRect } from './prompt-place';

/** The body's box on screen, and how high its head is over its feet' ground (m; null: no head). */
export interface OwnBody extends ScreenRect {
  headUp: number | null;
}

let current: OwnBody | null = null;
let wanted = 0;

/** A card that keeps off the body is showing (`on`) or gone; the scene measures while any is. */
export function wantOwnBody(on: boolean): void {
  wanted = Math.max(0, wanted + (on ? 1 : -1));
  if (wanted === 0 && !pinned) current = null;
}

/** Whether the scene should measure the body this frame. */
export function ownBodyWanted(): boolean {
  return wanted > 0;
}

/** Set by `pinOwnBody`: the scene's measure is ignored while a check holds one. */
let pinned = false;

/**
 * Debug handle only (`__FCH_COMBAT__.pinOwnBody`): hold the body's box on screen at `body`, so a
 * check can lay it where a fight's camera puts it (under the card); `null` hands it back.
 */
export function pinOwnBody(body: OwnBody | null): void {
  pinned = false;
  setOwnBodyOnScreen(body);
  pinned = body !== null;
}

export function setOwnBodyOnScreen(body: OwnBody | null): void {
  if (pinned) return;
  current = body
    ? {
        left: body.left,
        top: body.top,
        right: body.right,
        bottom: body.bottom,
        headUp: body.headUp,
      }
    : null;
}

/** A head this low over the ground or lower: the body lies (standing it is about 1.5 m). */
export const LYING_HEAD_UP = 0.6;

export function ownBodyOnScreen(): Readonly<OwnBody> | null {
  return current;
}
