import { z } from 'zod';

/**
 * Loose phrase matching for chat (#230): case, accents, punctuation and spacing are ignored, and a
 * phrase matches only whole words (`fag` never matches `fagus`, `ai` never matches `rain`). Content
 * checks use it on lines it ships (a stage's entry lines), the sim on player lines (reactions,
 * distress) and on his own lines (a stage's required beat), the server on his lines (banned
 * phrases).
 */

/** A phrase the rules match in chat (lower case, matched loosely). */
export const Phrase = z
  .string()
  .min(2)
  .max(60)
  .refine((s) => s === s.toLowerCase(), { message: 'Phrases are lower case' });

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

/** A matcher for a list of phrases (normalized once): the first that matches, or null. */
export function phraseMatcher(phrases: readonly string[]): (text: string) => string | null {
  const normalized = phrases
    .map((p) => ({ phrase: p, key: ` ${normalizeForMatch(p)} ` }))
    .filter((p) => p.key.trim().length > 0);
  return (text) => {
    const haystack = ` ${normalizeForMatch(text)} `;
    return normalized.find((p) => haystack.includes(p.key))?.phrase ?? null;
  };
}

/**
 * Whether a line carries every part of a required beat: for each group, at least one of its
 * phrases. No groups: always true.
 */
export function meetsPhraseGroups(text: string, groups: readonly (readonly string[])[]): boolean {
  return groups.every((group) => phraseMatcher(group)(text) !== null);
}
