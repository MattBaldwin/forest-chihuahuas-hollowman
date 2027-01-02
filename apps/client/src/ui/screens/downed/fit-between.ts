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
 * none of them as it is, and comes no closer to one than `FIT_GAP`. Otherwise its left edge and width: as wide as it was if that fits,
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
  // Closer than the gap counts too (#397 blind review, 10 sideways: the teammate row 1 px from
  // the health card and 45 px from the clock): it is then centred between them, gaps even.
  const covers = level.some((o) => o.left < card.right + FIT_GAP && o.right > card.left - FIT_GAP);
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
 * Where the card low in the picture goes (#397 review: "You're down" at the top covered the fight,
 * enemies cut off at the legs, and sideways it touched the player's head), so it covers none of
 * `others` (the stick and Light, still drawn while down). Upright, where the screen is narrow, it
 * keeps its width and rises until its bottom is `FIT_GAP` above the highest control it would
 * cover below it. Sideways it stays at the bottom, between them (`fitBetween`). Null when it covers
 * none as it is.
 */
export function lowSpot(
  card: Box,
  others: readonly Box[],
  viewportWidth: number,
  viewportHeight: number,
): { left: number; width: number } | { bottom: number } | null {
  if (viewportHeight > viewportWidth) {
    const under = others.filter(
      (o) =>
        o.left < card.right && o.right > card.left && o.bottom > card.top && o.top < card.bottom,
    );
    if (under.length === 0) return null;
    return { bottom: viewportHeight - Math.min(...under.map((o) => o.top)) + FIT_GAP };
  }
  return fitBetween(card, others, viewportWidth);
}

/**
 * How far down a card at the left goes so it covers none of `others` (#397 blind review: the
 * guide card sat four ways in four pictures, centred, at the left, hugging its words or not). One
 * rule: it stays at its left edge and its width, and steps down under each card or button it
 * would cover, until it covers none. Null when it covers none as it is; otherwise its new top.
 */
export function underCards(card: Box, others: readonly Box[]): number | null {
  const h = card.bottom - card.top;
  let top = card.top;
  for (let i = 0; i <= others.length; i++) {
    const hit = others.filter(
      (o) => o.left < card.right && o.right > card.left && o.bottom > top && o.top < top + h,
    );
    if (hit.length === 0) return top === card.top ? null : top;
    top = Math.max(...hit.map((o) => o.bottom)) + FIT_GAP;
  }
  return top;
}

/** How often the guide card checks what it would cover, ms. */
export const UNDER_CARDS_CHECK_MS = 100;
/** How long a higher spot must stay free before the card moves up into it, ms. */
export const UNDER_CARDS_UP_MS = 600;

/** Where the card stands (null: its own place) and a higher spot it waits on, since when. */
export interface CardSettle {
  top: number | null;
  up: { top: number; since: number } | null;
}

/**
 * The card's next top (#397, guide-clear-cards on the playable build: when the XP card slept the
 * guide card rose into the free spot at once, and the chat line, tied to the XP card, moved up
 * onto it a moment later). Down, at once, under whatever came; up only once that higher spot has
 * stayed free for `UNDER_CARDS_UP_MS`, so it never takes a place something else is moving into.
 */
export function settleTop(
  state: CardSettle,
  natural: number,
  wanted: number,
  now: number,
): CardSettle {
  const at = state.top ?? natural;
  if (wanted >= at - 0.5) return { top: wanted, up: null };
  if (state.up && Math.abs(state.up.top - wanted) < 0.5) {
    return now - state.up.since >= UNDER_CARDS_UP_MS ? { top: wanted, up: null } : state;
  }
  return { top: at, up: { top: wanted, since: now } };
}

/** Keeps the card in `ref` at its left edge, stepped down under what it would cover (`underCards`). */
export function useUnderCards(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const fit = underCardsFitter(() => ref.current, obstacles);
    fit();
    window.addEventListener('resize', fit);
    const timer = setInterval(fit, UNDER_CARDS_CHECK_MS);
    // A card coming back (the health card shown again as stamina drains or a hit lands): moved
    // the same frame, before its fade-in shows anything under the guide card (playable 13,
    // sideways: the guide card had risen into its empty place and lay on it as it came back).
    const shown =
      typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => fit());
    shown?.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-shown'],
    });
    return () => {
      window.removeEventListener('resize', fit);
      clearInterval(timer);
      shown?.disconnect();
    };
  }, [ref]);
}

/** What `underCardsFitter` moves: a card's box and its inline top. */
export interface FitCard {
  getBoundingClientRect(): Box;
  style: { top: string; removeProperty(name: string): unknown };
}

/**
 * One step of `useUnderCards`, on whatever element `card` gives now (#397 and playable 13, the
 * supervisor: sideways, "Fire out, embers still warm…" lay ON the health card. The guide card is
 * keyed by its step, so a new step is a new element; the hook had kept the first one and went on
 * fitting that, detached, while the new card stood at its own place over the health card). A new
 * element starts from its own place.
 */
export function underCardsFitter<E extends FitCard>(
  card: () => E | null,
  others: (el: E) => readonly Box[],
  now: () => number = () => performance.now(),
): () => void {
  let state: CardSettle = { top: null, up: null };
  let last: E | null = null;
  return () => {
    const el = card();
    if (!el) return;
    if (el !== last) {
      last = el;
      state = { top: null, up: null };
    }
    const was = el.style.top;
    el.style.removeProperty('top');
    const rect = el.getBoundingClientRect();
    const wanted = underCards(rect, others(el)) ?? rect.top;
    state = settleTop(state, rect.top, wanted, now());
    if (state.top === null || Math.abs(state.top - rect.top) < 0.5) {
      if (was) el.style.removeProperty('top');
    } else el.style.top = `${state.top.toFixed(1)}px`;
  };
}

/**
 * What a card keeps clear of: other cards, every touch button drawn (dim or not), the stick, and
 * what else the HUD shows in the cards' column (`data-guide-clear`: the XP card, chat lines, the
 * party; #397: in multiplayer upright the guide card lay on the XP card). Not one faded out
 * (#397: the health card, gone at full health, held the guide card under it), but one shown
 * again counts from that frame, while it still fades in (`data-shown`). `minOpacity`: fainter
 * than this does not count (the down and wake cards: the action buttons fading out as the player
 * goes down leave their place free).
 */
export function obstacles(el: HTMLElement, minOpacity = 0): DOMRect[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-keep-clear], [data-guide-clear], [data-touch-button], [data-testid="touch-stick"]',
    ),
    (o) => o,
  )
    .filter(
      (o) =>
        o !== el &&
        !el.contains(o) &&
        // Drawn (#397 follow-up: down alone, the stick is hidden, and its place is free)...
        getComputedStyle(o).visibility !== 'hidden' &&
        // ...and shown, or fading in (its opacity still 0 the frame it is shown again).
        (o.dataset.shown === 'true' || Number(getComputedStyle(o).opacity) > minOpacity),
    )
    .map((o) => o.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
}

/**
 * Fainter than this, a button or card is not in the way of the down and wake cards: the action
 * buttons fading out as the player goes down leave their place free.
 */
export const FAINT = 0.2;

/**
 * Sent on `window` each time `useLowClear` has placed the low box: the card inside, placed off the
 * body against that box (`useOffBody`), places itself again at once. A parent's effects run after
 * its children's, so without this the box moved after the card had placed itself that frame, and
 * the card was drawn away from its spot (playable build 16: the sideways woke card onto a body,
 * the upright down card for a frame across one).
 */
export const LOW_FIT_EVENT = 'fch-low-fit';

/**
 * Keeps the low card in `ref` clear of the stick and the buttons (`lowSpot`), as `useFitBetween`,
 * every frame. #397 follow-up (playable build 16): refitted twice a second and against buttons at
 * any opacity, its place stayed lifted over the fading buttons for up to half a second after they
 * had gone, and the card chose its spot off the body by that passing place. Fainter than `FAINT`
 * they leave their place free.
 */
export function useLowClear(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const place = () => {
      for (const p of ['left', 'width', 'transform', 'bottom']) el.style.removeProperty(p);
      const spot = lowSpot(
        el.getBoundingClientRect(),
        obstacles(el, FAINT),
        window.innerWidth,
        window.innerHeight,
      );
      if (!spot) return;
      if ('bottom' in spot) {
        el.style.bottom = `${spot.bottom.toFixed(1)}px`;
        return;
      }
      el.style.left = `${spot.left.toFixed(1)}px`;
      el.style.width = `${spot.width.toFixed(1)}px`;
      el.style.transform = 'none';
    };
    const fit = () => {
      raf = requestAnimationFrame(fit);
      place();
      // (A page stand-in in the unit tests has no events.)
      if (typeof window.dispatchEvent === 'function')
        window.dispatchEvent(new Event(LOW_FIT_EVENT));
    };
    fit();
    return () => cancelAnimationFrame(raf);
  }, [ref]);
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
