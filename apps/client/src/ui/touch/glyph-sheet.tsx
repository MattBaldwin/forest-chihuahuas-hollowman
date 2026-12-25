import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { ChatIcon, MapIcon } from '../screens/comms/comms-icons';
import { GLYPH_MIN, TouchGlyph } from './touch-icons';

/** The seven #336 glyphs, in the order `touch-icons.spec.ts` names them. */
export const GLYPH_SHEET = ['jump', 'crouch', 'dodge', 'light', 'gather', 'chat', 'map'] as const;

/**
 * Draws the seven #336 glyphs at their least size into `el`, one `[data-glyph]` box each, for
 * the end-to-end check that reads them in a real browser. Test builds only (`__FCH_GLYPHS__`).
 */
export function mountGlyphSheet(el: HTMLElement): void {
  const root = createRoot(el);
  flushSync(() =>
    root.render(
      <>
        {GLYPH_SHEET.map((name) => (
          <div key={name} data-glyph={name}>
            {name === 'chat' ? (
              <ChatIcon />
            ) : name === 'map' ? (
              <MapIcon />
            ) : (
              <TouchGlyph name={name === 'light' ? 'flashlight' : name} size={GLYPH_MIN} />
            )}
          </div>
        ))}
      </>,
    ),
  );
}
