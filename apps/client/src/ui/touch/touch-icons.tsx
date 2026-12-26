import type { TouchIcon } from '../../input/touch/touch-layout';
import { CarvedIcon } from '../icons/CarvedIcon';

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

export function TouchGlyph({ name, size = 26 }: { name: TouchIcon; size?: number }) {
  return <CarvedIcon name={name} size={size} />;
}
