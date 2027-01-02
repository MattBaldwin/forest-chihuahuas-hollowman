import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { LYING_HEAD_UP, ownBodyOnScreen, wantOwnBody } from '../../../camera/own-body-screen';
import { safeInsets } from '../../../camera/safe-insets';
import { FAINT, LOW_FIT_EVENT, obstacles, type Box } from './fit-between';
import { offBody, type Frame, type OffBodySpot } from './off-body';

/** From this opacity on, the card is seen and holds its place (the arrival has ended). */
const SHOWN = 0.999;

/** The HUD's margin inside the safe area, CSS px (`--space-3`). */
const MARGIN = 12;

/** The free frame of the screen for a card: inside the safe areas and the HUD's margin. */
export function cardFrame(): Frame {
  const s = safeInsets();
  return {
    left: s.left + MARGIN,
    top: s.top + MARGIN,
    right: window.innerWidth - s.right - MARGIN,
    bottom: window.innerHeight - s.bottom - MARGIN,
  };
}

/**
 * Keeps the card in `ref` off the local player's own body (`offBody`), every frame while it is
 * shown: moved with `translate` (its arrival animates `transform`), narrowed at a side, or drawn
 * as a strip (`data-line`). Its own place, as the CSS and the other fitting put it, stands while
 * nothing is in the way. Once seen, it stays put unless the body comes under it.
 */
export function useOffBody(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    wantOwnBody(true);
    let held: OffBodySpot | null = null;
    // The card's size in its own shape.
    let size: { w: number; h: number } | null = null;
    let raf = 0;
    const place = () => {
      const el = ref.current;
      if (!el) return;
      // Its own place, as the CSS and the other fitting put it: from its offsets, which leave
      // out this hook's `translate` (still gliding) and the arrival's `transform`.
      const parent = el.offsetParent;
      if (!parent || el.offsetWidth === 0 || el.offsetHeight === 0) return;
      const p = parent.getBoundingClientRect();
      const shaped = el.dataset.line === 'true' || el.style.width !== '';
      if (!shaped || !size) size = { w: el.offsetWidth, h: el.offsetHeight };
      const left = p.left + el.offsetLeft;
      // Held at its bottom (the low card), a card drawn as one line sits lower in its own place:
      // its own place is measured from its bottom there, from its top elsewhere.
      const fromBottom = getComputedStyle(parent).bottom !== 'auto';
      const top = fromBottom
        ? p.top + el.offsetTop + el.offsetHeight - size.h
        : p.top + el.offsetTop;
      const own: Box = { left, top, right: left + size.w, bottom: top + size.h };
      const upright = window.innerHeight > window.innerWidth;
      const body = ownBodyOnScreen();
      const others = obstacles(el, FAINT);
      // Held only once fully shown. Through its arrival (the down card waits unseen for the fall,
      // `useLying`, then fades in) it is placed afresh each frame: its own place can still be
      // settling then, lifted over controls that are still fading out, and a spot chosen to keep
      // off that passing place would be kept for the whole count (build 16, up-2).
      const seen = Number(getComputedStyle(el).opacity) >= SHOWN;
      const spot = offBody(own, body, others, cardFrame(), upright, held, seen);
      // The last choice and what it went by, for checks and stills (not read by the game).
      (el as HTMLElement & { offBodyWhy?: unknown }).offBodyWhy = { own, body, others, spot };
      const moved = Math.abs(spot.left - own.left) > 0.5 || Math.abs(spot.top - own.top) > 0.5;
      held = spot;
      // Its shape first (one line, or narrowed at a side), then the move from where it is drawn
      // in that shape: in one line it sits lower in a card held at its bottom.
      const narrow = spot.right - spot.left < size.w - 0.5;
      el.style.width = narrow ? `${(spot.right - spot.left).toFixed(1)}px` : '';
      // It glides to a new spot only once shown; before, a move is made unseen or nearly so, in
      // one frame, and never slides across the body on its way (build 16).
      el.style.transition = seen ? '' : 'none';
      el.dataset.line = spot.line ? 'true' : 'false';
      el.dataset.bare = spot.bare ? 'true' : 'false';
      // Where it was put and why, for checks: its own place or a move.
      el.dataset.offBody = moved
        ? [spot.left, spot.top, spot.right, spot.bottom].map(Math.round).join(',')
        : 'own';
      const drawnTop = parent.getBoundingClientRect().top + el.offsetTop;
      const drawnLeft = parent.getBoundingClientRect().left + el.offsetLeft;
      el.style.translate = moved
        ? `${(spot.left - drawnLeft).toFixed(1)}px ${(spot.top - drawnTop).toFixed(1)}px`
        : '';
    };
    const fit = () => {
      raf = requestAnimationFrame(fit);
      place();
    };
    fit();
    // Again at once whenever the low box it sits in has been placed (`LOW_FIT_EVENT`).
    window.addEventListener(LOW_FIT_EVENT, place);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener(LOW_FIT_EVENT, place);
      wantOwnBody(false);
    };
  }, [ref]);
}

/** The longest the down card waits for the body to lie, ms (no body drawn, a slow page). */
export const LIE_WAIT_MAX_MS = 1800;

/**
 * Whether the local body lies on the ground yet (its head under `LYING_HEAD_UP`), from the moment
 * this mounts; true after `LIE_WAIT_MAX_MS` whatever the body does.
 */
export function useLying(): boolean {
  const [lying, setLying] = useState(false);
  useEffect(() => {
    if (lying) return;
    wantOwnBody(true);
    const since = performance.now();
    let raf = 0;
    const check = () => {
      const up = ownBodyOnScreen()?.headUp;
      if (
        (up !== null && up !== undefined && up <= LYING_HEAD_UP) ||
        performance.now() - since > LIE_WAIT_MAX_MS
      ) {
        setLying(true);
        return;
      }
      raf = requestAnimationFrame(check);
    };
    raf = requestAnimationFrame(check);
    return () => {
      cancelAnimationFrame(raf);
      wantOwnBody(false);
    };
  }, [lying]);
  return lying;
}
