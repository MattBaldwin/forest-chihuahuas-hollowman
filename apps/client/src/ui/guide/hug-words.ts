/**
 * The guide card's width when it ends at its words (#393 review, #397 blind review rule 6): its
 * right padding after the end of its longest line, as on the left. Measured from the card's own
 * inner edge, not the text's box: with one line, the text's box is only as wide as its words, so
 * a card measured by it never narrowed (36 against 72-76 image px of side space).
 * Null when it already fits (to within a pixel) or nothing is laid out.
 */
/** Room left past the longest line so it does not wrap at the exact width, CSS px. */
export const FIT_SLACK = 2;

export function hugWidth(
  card: { width: number; right: number },
  paddingRight: number,
  lines: readonly { right: number; width: number }[],
): number | null {
  const shown = lines.filter((r) => r.width > 0);
  if (shown.length === 0 || card.width <= 0) return null;
  const end = Math.max(...shown.map((r) => r.right));
  const spare = card.right - paddingRight - end;
  // A little slack: at exactly its words' width the browser may wrap the last word.
  return spare > FIT_SLACK + 1 ? Math.ceil(card.width - spare + FIT_SLACK) : null;
}

/** How many lines a text's client rects lie on (rects on one line share its top, to a pixel). */
export function lineCount(rects: readonly { top: number; width: number }[]): number {
  const tops: number[] = [];
  for (const r of rects) {
    if (r.width <= 0) continue;
    if (!tops.some((t) => Math.abs(t - r.top) < 2)) tops.push(r.top);
  }
  return tops.length;
}

/**
 * How far the text's longest line ends past the card's inner right edge, CSS px (0 or less: it
 * fits). #397 follow-up (the supervisor, on an iPhone): as the search step's words changed, the
 * last word hung out past the card for a picture or more, the card still as narrow as it was.
 */
export function overhang(
  card: { right: number },
  paddingRight: number,
  lines: readonly { right: number; width: number }[],
): number {
  const shown = lines.filter((r) => r.width > 0);
  if (shown.length === 0) return 0;
  return Math.max(...shown.map((r) => r.right)) - (card.right - paddingRight);
}
