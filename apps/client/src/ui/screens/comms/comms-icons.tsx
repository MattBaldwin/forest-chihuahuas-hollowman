import type { PingIcon } from '@fch/content';
import { PING_GLYPHS } from '../../../comms/ping-glyphs';

/** A speech bubble (the chat button). */
export function ChatIcon({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
      <path
        d="M4.5 5.2h15a1.6 1.6 0 0 1 1.6 1.6v8.6a1.6 1.6 0 0 1-1.6 1.6H11l-4.6 3.6v-3.6H4.5a1.6 1.6 0 0 1-1.6-1.6V6.8a1.6 1.6 0 0 1 1.6-1.6Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M7.5 9.6h9M7.5 12.8h6"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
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
