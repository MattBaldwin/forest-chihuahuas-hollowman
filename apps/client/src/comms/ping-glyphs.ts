import type { PingIcon } from '@fch/content';

/**
 * The marker glyphs (24 × 24, stroked in `currentColor`), shared by the ping picker and the
 * world markers. Static markup from this file only, never from content or the network.
 */
export const PING_GLYPHS: Readonly<Record<PingIcon, string>> = {
  WARNING:
    '<path d="M12 3.2 21.6 19.6a.9.9 0 0 1-.78 1.35H3.18a.9.9 0 0 1-.78-1.35Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>' +
    '<path d="M12 9.2v5.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' +
    '<circle cx="12" cy="17.4" r="1.25" fill="currentColor"/>',
  LOOT:
    '<path d="M7 4h10l4.2 5.2L12 20.4 2.8 9.2Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>' +
    '<path d="M2.8 9.2h18.4M9.4 4 8 9.2l4 11.2 4-11.2L14.6 4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" opacity=".8"/>',
  WAYPOINT:
    '<path d="M12 21.2s-6.6-6.3-6.6-11.3a6.6 6.6 0 0 1 13.2 0c0 5-6.6 11.3-6.6 11.3Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>' +
    '<circle cx="12" cy="9.9" r="2.4" fill="currentColor"/>',
};

/** Glyphs for status markers only (#42), which are not ping types: a pack, a downed teammate. */
export const STATUS_GLYPHS = {
  /*
   * A teammate down (#296 round 8): a figure fallen on its side on the ground line, one arm
   * reaching up. Cut solid, like the HUD's glyphs, not a thin warning triangle.
   */
  DOWNED:
    '<circle cx="4.7" cy="14.3" r="2.7" fill="currentColor"/>' +
    '<path d="M8 12.2 15.9 13.4 15.5 17.6 7.5 16.9Z" fill="currentColor"/>' +
    '<path d="M15.6 13.7 21.7 15.3 21.2 18.8 15.2 17.5Z" fill="currentColor"/>' +
    '<path d="M9.8 13.2 12 6.6" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>' +
    '<circle cx="12.5" cy="5.2" r="1.7" fill="currentColor"/>' +
    '<path d="M1.8 20.6h20.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  /*
   * A teammate on their feet (#397, the supervisor: down with a team, "crawl toward your
   * teammate" points at them): a standing figure, head and shoulders over a body, cut solid.
   */
  MATE:
    '<circle cx="12" cy="5.4" r="3" fill="currentColor"/>' +
    '<path d="M6.2 21v-5.6a5.8 5.8 0 0 1 11.6 0V21Z" fill="currentColor"/>' +
    '<path d="M2.6 21.4h18.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  PACK:
    // A backpack: carry loop, body, flap seam, front pocket and a shoulder strap at each side.
    '<path d="M9.6 5.6V4.5a1.5 1.5 0 0 1 1.5-1.5h1.8a1.5 1.5 0 0 1 1.5 1.5v1.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
    '<path d="M6.4 9a3.4 3.4 0 0 1 3.4-3.4h4.4A3.4 3.4 0 0 1 17.6 9v11a1 1 0 0 1-1 1H7.4a1 1 0 0 1-1-1Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>' +
    '<path d="M6.4 11.2h11.2" stroke="currentColor" stroke-width="1.5"/>' +
    '<path d="M9 14.4h6v3.8a.8.8 0 0 1-.8.8H9.8a.8.8 0 0 1-.8-.8Z" fill="currentColor" opacity=".85"/>' +
    '<path d="M6.4 12.6H5.2a1 1 0 0 0-1 1v4.6M17.6 12.6h1.2a1 1 0 0 1 1 1v4.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
} as const;
export type StatusIcon = keyof typeof STATUS_GLYPHS;

/** An `<svg>` element string for `icon`. */
export function glyphSvg(icon: PingIcon | StatusIcon, size: number): string {
  const body =
    icon in STATUS_GLYPHS ? STATUS_GLYPHS[icon as StatusIcon] : PING_GLYPHS[icon as PingIcon];
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false">${body}</svg>`;
}
