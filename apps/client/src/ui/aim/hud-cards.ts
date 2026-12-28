import type { Box } from './aim-clear';

/** How often the cards' boxes are read again, ms: they move only with the HUD's layout. */
const CARDS_MS = 250;

let boxes: readonly Box[] = [];
let readAt = -Infinity;

/**
 * The HUD's cards on screen now (every `data-keep-clear` element, and the downed rows), read at
 * most four times a second.
 */
export function hudCards(now = performance.now()): readonly Box[] {
  if (now - readAt < CARDS_MS) return boxes;
  readAt = now;
  const els = document.querySelectorAll<HTMLElement>(
    '[data-keep-clear], [data-testid="downed-stack"]',
  );
  boxes = Array.from(els, (el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
  return boxes;
}

/** Tests: read the cards again on the next call. */
export function forgetHudCards(): void {
  readAt = -Infinity;
}
