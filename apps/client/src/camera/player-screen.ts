/**
 * Where the local player is drawn on screen (CSS px), as the scene projected it last frame (#337),
 * or null before the first frame or with no body. The HUD reads it to keep marks off the player;
 * it changes every frame, so it is a plain value read on demand, not a store anyone re-renders on.
 */
import type { ScreenRect } from './prompt-place';

let current: ScreenRect | null = null;

export function setPlayerOnScreen(rect: ScreenRect | null): void {
  if (!rect) {
    current = null;
    return;
  }
  current ??= { left: 0, top: 0, right: 0, bottom: 0 };
  current.left = rect.left;
  current.top = rect.top;
  current.right = rect.right;
  current.bottom = rect.bottom;
}

export function playerOnScreen(): Readonly<ScreenRect> | null {
  return current;
}
