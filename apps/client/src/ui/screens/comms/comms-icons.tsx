import type { PingIcon } from '@fch/content';
import { PING_GLYPHS } from '../../../comms/ping-glyphs';
import { CarvedIcon } from '../../icons/CarvedIcon';
import { GLYPH_MIN } from '../../touch/touch-icons';

/*
 * #336: the top row's Chat and Ping buttons, carved like every touch glyph (`carved-icons.ts`): a
 * bubble with three dots cut out, and a folded map with a pin cut through it. The world's ping
 * markers keep their own glyphs (`PING_GLYPHS`).
 */

/** A speech bubble (the chat button). */
export function ChatIcon({ size = GLYPH_MIN }: { size?: number }) {
  return <CarvedIcon name="chat" size={Math.max(GLYPH_MIN, size)} />;
}

/** A folded map with a pin (the ping button). */
export function MapIcon({ size = GLYPH_MIN }: { size?: number }) {
  return <CarvedIcon name="map" size={Math.max(GLYPH_MIN, size)} />;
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
