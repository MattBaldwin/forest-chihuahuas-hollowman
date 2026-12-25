import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { CarvedIcon } from '../icons/CarvedIcon';
import { CARVED_NAMES } from '../icons/carved-icons';
import { GLYPH_MIN } from './touch-icons';

/** Every carved glyph (#336), in the order `touch-icons.spec.ts` names them. */
export const GLYPH_SHEET = CARVED_NAMES;

/**
 * Draws every carved glyph at its least size into `el`, one `[data-glyph]` box each, for the
 * end-to-end check that reads them in a real browser. Test builds only (`__FCH_GLYPHS__`).
 */
export function mountGlyphSheet(el: HTMLElement): void {
  const root = createRoot(el);
  flushSync(() =>
    root.render(
      <>
        {GLYPH_SHEET.map((name) => (
          <div key={name} data-glyph={name}>
            <CarvedIcon name={name} size={GLYPH_MIN} />
          </div>
        ))}
      </>,
    ),
  );
}
