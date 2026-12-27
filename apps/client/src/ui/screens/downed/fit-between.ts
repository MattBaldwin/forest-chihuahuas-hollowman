import { useLayoutEffect, type RefObject } from 'react';

/** A screen box, CSS px. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Room kept between the card and a card beside it, CSS px. */
export const FIT_GAP = 8;

/**
 * Where a centred card goes so it covers none of `others` beside it (#296 round 9: sideways in
 * Safari's 750 px, "You're down" reached the clock card). Only `others` level with the card
 * count; those left of the screen's middle bound it on the left, the rest on the right. One
 * across the middle is not beside it, and no move sideways clears it: it does not count (#393:
 * upright, the guide line pushed the woke card half off the left edge). Null when the card covers
 * none of them as it is. Otherwise its left edge and width: as wide as it was if that fits,
 * centred in the room between them, never narrower than `minWidth`, and always on screen.
 */
export function fitBetween(
  card: Box,
  others: readonly Box[],
  viewportWidth: number,
  minWidth = 240,
): { left: number; width: number } | null {
  const mid = viewportWidth / 2;
  const level = others.filter(
    (o) => o.bottom > card.top && o.top < card.bottom && (o.right <= mid || o.left >= mid),
  );
  const covers = level.some((o) => o.left < card.right && o.right > card.left);
  if (!covers) return null;
  let from = 0;
  let to = viewportWidth;
  for (const o of level) {
    if ((o.left + o.right) / 2 < mid) from = Math.max(from, o.right + FIT_GAP);
    else to = Math.min(to, o.left - FIT_GAP);
  }
  const width = Math.min(
    viewportWidth - 2 * FIT_GAP,
    Math.max(minWidth, Math.min(card.right - card.left, to - from)),
  );
  const left = from + (to - from - width) / 2;
  return { left: Math.max(FIT_GAP, Math.min(viewportWidth - FIT_GAP - width, left)), width };
}

/**
 * Keeps the card in `ref` clear of the cards marked `data-keep-clear` and the touch buttons beside
 * it: checked after
 * layout, on resize, and twice a second (the cards beside it change with the clock and the
 * team). Its own place in CSS stands while nothing is in the way.
 */
export function useFitBetween(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.removeProperty('left');
      el.style.removeProperty('width');
      el.style.removeProperty('transform');
      // The cards beside it, and (#296 round 10 review: sideways with three rows, the card came
      // down over Light) every touch button drawn, dim or not.
      const others = Array.from(
        document.querySelectorAll<HTMLElement>('[data-keep-clear], [data-touch-button]'),
        (o) => o,
      )
        .filter(
          (o) =>
            o !== el &&
            !el.contains(o) &&
            (o.dataset.touchButton === undefined || Number(getComputedStyle(o).opacity) > 0),
        )
        .map((o) => o.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      const spot = fitBetween(el.getBoundingClientRect(), others, window.innerWidth);
      if (!spot) return;
      el.style.left = `${spot.left.toFixed(1)}px`;
      el.style.width = `${spot.width.toFixed(1)}px`;
      el.style.transform = 'none';
    };
    fit();
    window.addEventListener('resize', fit);
    const timer = setInterval(fit, 500);
    return () => {
      window.removeEventListener('resize', fit);
      clearInterval(timer);
    };
  }, [ref]);
}
