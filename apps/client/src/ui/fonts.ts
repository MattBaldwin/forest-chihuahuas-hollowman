// Self-hosted Google Fonts (OFL-1.1) via Fontsource; recorded in ASSETS.md.
// Latin subset only, and only the weights the art direction uses.
import '@fontsource/im-fell-english/latin-400.css';
import '@fontsource/barlow-semi-condensed/latin-400.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';

/** Every face above, so they can be loaded up front (offline play needs them all cached). */
export const FONT_FACES: readonly string[] = [
  '400 1em "IM Fell English"',
  '400 1em "Barlow Semi Condensed"',
  '600 1em "Barlow Semi Condensed"',
  '700 1em "Barlow Condensed"',
];

/** Load every face now instead of on first use. */
export function preloadFonts(): Promise<unknown> {
  return Promise.all(FONT_FACES.map((face) => document.fonts.load(face).catch(() => [])));
}
