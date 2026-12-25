import type { TouchIcon } from '../../input/touch/touch-layout';
import { CarvedIcon } from '../icons/CarvedIcon';

/*
 * Touch button glyphs (#219, #336): every one is a carved glyph from `ui/icons/carved-icons.ts`,
 * the one source for the game's button marks (with the top row's chat, map and pack).
 */

/** The least box a touch glyph is drawn in (#336): 20 pt, the ink filling it. */
export const GLYPH_MIN = 20;

export function TouchGlyph({ name, size = 26 }: { name: TouchIcon; size?: number }) {
  return <CarvedIcon name={name} size={size} />;
}
