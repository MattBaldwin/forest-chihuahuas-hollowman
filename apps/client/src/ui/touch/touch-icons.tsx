import type { TouchIcon } from '../../input/touch/touch-layout';
import { CarvedIcon } from '../icons/CarvedIcon';
import { CARVED_INK } from '../icons/carved-icons';

/*
 * Touch button glyphs (#219, #336): every one is a carved glyph from `ui/icons/carved-icons.ts`,
 * the one source for the game's button marks (with the top row's chat, map and pack).
 */

/** The least box a touch glyph is drawn in (#336): 20 pt, the ink filling it. */
export const GLYPH_MIN = 20;
/** #296 round 8: the small buttons' glyphs (round 7's 24 pt read small in 48-56 pt discs: +21%). */
export const GLYPH_SMALL = 29;
/** #296 round 8: the corner button's glyph, as a share of its disc (84 pt: 50 pt, round 7's 39 +29%). */
export const CORNER_GLYPH = 0.6;

/**
 * #296 round 8: a small disc's glyph is at most 26 pt of ink tall, so the tallest (gather, pick
 * up, Dodge) leave their caption its room from the rim; the rest are drawn at the full 29.
 */
export const GLYPH_INK_MAX = 26;

/** The size to draw a small disc's glyph at: `GLYPH_SMALL`, or less for a tall one. */
export function smallGlyphSize(name: TouchIcon): number {
  const ink = CARVED_INK[name];
  return Math.min(GLYPH_SMALL, Math.floor((GLYPH_INK_MAX * 23) / (ink.bottom - ink.top)));
}

export function TouchGlyph({ name, size = 26 }: { name: TouchIcon; size?: number }) {
  // Cut to its ink, so the glyph and caption centre in the disc by what is drawn (#296 round 8).
  return <CarvedIcon name={name} size={size} fitInk />;
}
