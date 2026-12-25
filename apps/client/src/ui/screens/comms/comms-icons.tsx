import type { PingIcon } from '@fch/content';
import { PING_GLYPHS } from '../../../comms/ping-glyphs';
import { GLYPH_MIN, HeavyShapes, type HeavyGlyph } from '../../touch/touch-icons';

/*
 * #336: the top row's Chat and Ping buttons, heavy like the touch glyphs (filled, told apart by
 * silhouette): a bubble with three dots cut out, and a folded map with a pin cut out of it. The
 * world's ping markers keep their own glyphs (`PING_GLYPHS`).
 */
const CHAT: HeavyGlyph = {
  fill: [
    'M12 3.5c5 0 9.5 3.3 9.5 7.8S17 19 12 19c-1 0-2-.1-3-.4L3.5 21.5l1.7-4.4C3.4 15.6 2.5 13.5 2.5 11.3 2.5 6.8 7 3.5 12 3.5Z' +
      'M8.9 11.3a1.6 1.6 0 1 0-3.2 0 1.6 1.6 0 0 0 3.2 0Z' +
      'M13.6 11.3a1.6 1.6 0 1 0-3.2 0 1.6 1.6 0 0 0 3.2 0Z' +
      'M18.3 11.3a1.6 1.6 0 1 0-3.2 0 1.6 1.6 0 0 0 3.2 0Z',
  ],
};

const MAP: HeavyGlyph = {
  fill: [
    'M1.5 6.6 7.3 4.2v15.4l-5.8 2.4Z',
    'M9.4 4.2l5.2 2.4v15.4l-5.2-2.4Z' +
      'M12 15.6c-1.5-1.5-2.1-2.5-2.1-3.6a2.1 2.1 0 0 1 4.2 0c0 1.1-.6 2.1-2.1 3.6Z',
    'M16.7 6.6l5.8-2.4v15.4l-5.8 2.4Z',
  ],
};

function Heavy({ glyph, size }: { glyph: HeavyGlyph; size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
      <HeavyShapes glyph={glyph} />
    </svg>
  );
}

/** A speech bubble (the chat button). */
export function ChatIcon({ size = GLYPH_MIN }: { size?: number }) {
  return <Heavy glyph={CHAT} size={Math.max(GLYPH_MIN, size)} />;
}

/** A folded map with a pin (the ping button). */
export function MapIcon({ size = GLYPH_MIN }: { size?: number }) {
  return <Heavy glyph={MAP} size={Math.max(GLYPH_MIN, size)} />;
}

/** A ping type's glyph (the same markup the world markers use). */
export function PingGlyph({ icon, size = 22 }: { icon: PingIcon; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      // Static markup from `PING_GLYPHS` only, never from content or the network.
      dangerouslySetInnerHTML={{ __html: PING_GLYPHS[icon] }}
    />
  );
}
