import { useLayoutEffect, type RefObject } from 'react';

/** A box on screen, CSS px. */
export interface TagBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Fainter than this, a card hides nothing (it is fading out, or not yet in). */
const SHOWN = 0.2;

/**
 * For each tag, whether it lies under any of the cards (#393, playable 16, the supervisor: upright,
 * the crew's names Pip and Spike shone through the right edge of the "You woke at camp" card). A
 * name tag hides under any card rather than show through it.
 */
export function underCards(tags: readonly TagBox[], cards: readonly TagBox[]): boolean[] {
  return tags.map((t) =>
    cards.some((c) => t.left < c.right && c.left < t.right && t.top < c.bottom && c.top < t.bottom),
  );
}

/**
 * Hides each child of `ref` (the party's name chips) while it lies under a HUD card that shows
 * (`data-keep-clear`, fainter than `SHOWN` not counted), every frame; back once the card goes or
 * moves off it. Presentation only.
 */
export function useHideUnderCards(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    if (typeof requestAnimationFrame !== 'function') return;
    let raf = 0;
    const check = () => {
      raf = requestAnimationFrame(check);
      const el = ref.current;
      if (!el) return;
      const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-keep-clear]'))
        .filter((c) => !c.contains(el) && !el.contains(c))
        .filter((c) => {
          const s = getComputedStyle(c);
          return s.visibility !== 'hidden' && Number(s.opacity) > SHOWN;
        })
        .map((c) => c.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      const tags = Array.from(el.children) as HTMLElement[];
      const hidden = underCards(
        tags.map((t) => t.getBoundingClientRect()),
        cards,
      );
      tags.forEach((t, i) => {
        t.style.visibility = hidden[i] ? 'hidden' : '';
        t.dataset.underCard = hidden[i] ? 'true' : 'false';
      });
    };
    check();
    return () => cancelAnimationFrame(raf);
  }, [ref]);
}
