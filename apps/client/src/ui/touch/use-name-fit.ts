/**
 * The name beside Use hugs its words (#393 review: "Camp / fire" and "Loose / Stones" broke in two
 * in a box with a third of its width empty). Display only.
 */

/** Its padding, px a side: as drawn, and tightened to keep a name on one line. */
export const USE_NAME_PAD = 10;
export const USE_NAME_PAD_TIGHT = 6;

/**
 * How the name fits in `room` px: on one line as drawn, on one line with the tighter padding, or
 * wrapped (then hugging its widest line, `widestLine`).
 */
export function fitUseName(natural: number, room: number): 'ONE_LINE' | 'TIGHT' | 'WRAP' {
  if (natural <= room) return 'ONE_LINE';
  if (natural - 2 * (USE_NAME_PAD - USE_NAME_PAD_TIGHT) <= room) return 'TIGHT';
  return 'WRAP';
}

/** The widest line of wrapped text, px, from its pieces' boxes (`Range.getClientRects`). */
export function widestLine(rects: readonly { left: number; right: number; top: number }[]): number {
  const lines = new Map<number, { left: number; right: number }>();
  for (const r of rects) {
    const key = Math.round(r.top);
    const line = lines.get(key);
    if (line) {
      line.left = Math.min(line.left, r.left);
      line.right = Math.max(line.right, r.right);
    } else lines.set(key, { left: r.left, right: r.right });
  }
  let widest = 0;
  for (const l of lines.values()) widest = Math.max(widest, l.right - l.left);
  return widest;
}
