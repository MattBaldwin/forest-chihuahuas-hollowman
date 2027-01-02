import { FIT_GAP, type Box } from './fit-between';

/**
 * Where a down or wake card goes so it never covers the local player's own body (#397 follow-up,
 * the supervisor's fall films: "You're down" hid the lower half of the body through the whole
 * fall, upright and sideways, and "You woke at camp" the whole get-up sideways: the two strongest
 * moments of a death).
 *
 * The card's own place stands while it covers neither the body nor anything in `others` (cards,
 * buttons, the stick). Otherwise, in this order, the first place that covers none of them:
 * - upright: lower down, at the bottom of the screen, over the controls' area (empty while down);
 *   then high, just under the top bar's cards; then just under the body, or just over it;
 * - sideways: at a side, left of the body or right of it, at the card's own height, then in the
 *   middle of the screen's height, then under the top cards;
 * - both: one line (its title and count only) at the bottom, then under the top cards, just
 *   under the body or just over it, then at the top.
 * When none is free of everything: of those off the body, the one covering least of the rest.
 */

/** The height of the card as a strip (title and count, and its short line), CSS px. */
export const LINE_HEIGHT = 66;
/** The strip without its short line, where even that does not fit, CSS px. */
export const BARE_HEIGHT = 44;
/** The widest the card is as one line, CSS px (its title and count: "You're down 0:37"). */
export const LINE_WIDTH = 260;
/** The narrowest a card at a side may be, CSS px: narrower, its words stack too tall. */
export const SIDE_MIN_WIDTH = 220;

/** The screen's free frame: its edges, less the safe areas and the HUD's margins. */
export interface Frame {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A place for the card: its box on screen, and whether it is drawn as one line. */
export interface OffBodySpot extends Box {
  line: boolean;
  /** A strip without its short line (`BARE_HEIGHT`). */
  bare?: boolean;
}

/** How much of `b` the box `a` covers, px². */
const area = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

const hits = (a: Box, b: Box, gap: number): boolean =>
  a.left < b.right + gap &&
  a.right > b.left - gap &&
  a.top < b.bottom + gap &&
  a.bottom > b.top - gap;

/**
 * Whether `spot` covers the body or anything in `others`. (The places tried are made inside the
 * frame; the card's own place is where the CSS put it, and stands as it is.)
 */
export function spotFree(spot: Box, body: Box | null, others: readonly Box[]): boolean {
  if (body && hits(spot, body, FIT_GAP)) return false;
  return !others.some((o) => hits(spot, o, 0));
}

/** The places to try for a card of `card`'s size, in order (see the file's comment). */
export function offBodySpots(
  card: Box,
  body: Box,
  frame: Frame,
  upright: boolean,
  others: readonly Box[] = [],
): OffBodySpot[] {
  const w = card.right - card.left;
  const h = card.bottom - card.top;
  const out: OffBodySpot[] = [{ ...card, line: false }];
  // Only places inside the frame (the card's own place stands where the CSS put it).
  const at = (left: number, top: number, width: number, height: number, line: boolean) => {
    const spot = { left, top, right: left + width, bottom: top + height, line };
    if (
      spot.left >= frame.left - 0.5 &&
      spot.top >= frame.top - 0.5 &&
      spot.right <= frame.right + 0.5 &&
      spot.bottom <= frame.bottom + 0.5
    )
      out.push(spot);
  };
  // Just under each card in the top half of the screen (the top bar's cards and buttons).
  const half = (frame.top + frame.bottom) / 2;
  const underTop = others.filter((o) => o.bottom < half).map((o) => o.bottom + FIT_GAP);
  if (upright) {
    // Lower down, over the controls' area; else high, under the top bar.
    at(card.left, frame.bottom - h, w, h, false);
    for (const top of underTop) at(card.left, top, w, h, false);
    // Just under the body, then just over it.
    at(card.left, body.bottom + FIT_GAP, w, h, false);
    at(card.left, body.top - FIT_GAP - h, w, h, false);
  } else {
    // Its own height, just under each card in the top half (the upper corners, beside the body),
    // the middle of the screen's height, the top.
    const tops = [card.top, ...underTop, (frame.top + frame.bottom - h) / 2, frame.top];
    // The side with more room first.
    const sides = [
      { from: frame.left, to: body.left - FIT_GAP },
      { from: body.right + FIT_GAP, to: frame.right },
    ].sort((a, b) => b.to - b.from - (a.to - a.from));
    for (const top of tops) {
      for (const s of sides) {
        const width = Math.min(w, s.to - s.from);
        if (width < SIDE_MIN_WIDTH) continue;
        // Narrower, its words wrap onto more lines: about this much taller.
        const tall = h * Math.sqrt(w / width);
        // Towards the body's side of its room, as near its own place as it can stand.
        const left = s.from === frame.left ? s.to - width : s.from;
        at(left, Math.max(frame.top, Math.min(frame.bottom - tall, top)), width, tall, false);
      }
    }
  }
  // One line: its title and count only, so narrower; centred, else beside the body.
  const lineW = Math.min(w, LINE_WIDTH, frame.right - frame.left);
  const lefts = [
    (frame.left + frame.right - lineW) / 2,
    body.left - FIT_GAP - lineW,
    body.right + FIT_GAP,
  ];
  const lineTops = [
    frame.bottom - LINE_HEIGHT,
    ...underTop,
    body.bottom + FIT_GAP,
    body.top - FIT_GAP - LINE_HEIGHT,
    frame.top,
  ];
  for (const top of lineTops) for (const left of lefts) at(left, top, lineW, LINE_HEIGHT, true);
  // Last, without its short line (only the title and the count), where nothing else keeps off it.
  const bareTops = [
    frame.bottom - BARE_HEIGHT,
    ...underTop,
    body.bottom + FIT_GAP,
    body.top - FIT_GAP - BARE_HEIGHT,
    frame.top,
  ];
  const n = out.length;
  for (const top of bareTops) for (const left of lefts) at(left, top, lineW, BARE_HEIGHT, true);
  for (let i = n; i < out.length; i++) out[i]!.bare = true;
  return out;
}

/**
 * The card's place (see the file's comment). `held`, the place it stands in now, and `seen`,
 * whether it shows: once seen it keeps `held` unless the body comes under it; unseen, it takes the
 * first free place afresh, its own place first.
 */
export function offBody(
  card: Box,
  body: Box | null,
  others: readonly Box[],
  frame: Frame,
  upright: boolean,
  held: OffBodySpot | null = null,
  seen = false,
): OffBodySpot {
  // Once seen, it stays where it is unless the body comes under it (the supervisor: a card that
  // moves while it is read is lost); the controls round it no longer move it. Before, it takes
  // the first free place afresh each frame, its own place first.
  if (seen && held && (!body || spotFree(held, body, []))) return held;
  if (!body) return { ...card, line: false };
  const spots = offBodySpots(card, body, frame, upright, others);
  const free = spots.find((s) => spotFree(s, body, others));
  if (free) return free;
  // None free of everything: the body matters most (#397 follow-up), so of those off the body,
  // the one that covers the least of the rest.
  let best: OffBodySpot | null = null;
  let least = Infinity;
  for (const s of spots) {
    if (!spotFree(s, body, [])) continue;
    const covered = others.reduce((sum, o) => sum + area(s, o), 0);
    if (covered < least) {
      least = covered;
      best = s;
    }
  }
  return best ?? spots.find((s) => s.line) ?? { ...card, line: false };
}
