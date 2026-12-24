import { normalizeForMatch } from '@fch/content';

/**
 * Chat phrase helpers (#230). Matching itself lives in `@fch/content` (content checks use it on
 * the lines they ship); re-exported here for the sim's callers. Near-duplicate checks are here.
 */
export { meetsPhraseGroups, normalizeForMatch, phraseMatcher } from '@fch/content';

/** Character trigrams of the normalized text (for near-duplicate checks). */
export function trigrams(text: string): Set<string> {
  const t = normalizeForMatch(text).replace(/ /g, '');
  const out = new Set<string>();
  if (t.length < 3) {
    if (t.length > 0) out.add(t);
    return out;
  }
  for (let i = 0; i + 3 <= t.length; i++) out.add(t.slice(i, i + 3));
  return out;
}

/** Jaccard similarity of two texts' trigrams, 0 (nothing shared) to 1 (the same). */
export function similarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (ta.size === 0 && tb.size === 0) return 1;
  let shared = 0;
  for (const g of ta) if (tb.has(g)) shared++;
  return shared / (ta.size + tb.size - shared);
}
