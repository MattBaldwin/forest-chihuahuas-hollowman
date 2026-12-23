/**
 * Loose phrase matching for chat (#230): case, accents, punctuation and spacing are ignored, and a
 * phrase matches only whole words (`fag` never matches `fagus`, `ai` never matches `rain`). The
 * sim uses it on player lines (reactions, distress); the server uses it on his lines (banned
 * phrases).
 */

/** Lower case, accents dropped, apostrophes removed, everything else not a letter or digit a space. */
export function normalizeForMatch(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** A matcher for a list of phrases (normalized once). */
export function phraseMatcher(phrases: readonly string[]): (text: string) => string | null {
  const normalized = phrases
    .map((p) => ({ phrase: p, key: ` ${normalizeForMatch(p)} ` }))
    .filter((p) => p.key.trim().length > 0);
  return (text) => {
    const haystack = ` ${normalizeForMatch(text)} `;
    return normalized.find((p) => haystack.includes(p.key))?.phrase ?? null;
  };
}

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
