import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';

/*
 * The filter for names players choose (#64: chihuahua names, shown to other players). The sim
 * folds a name (case, accents, look-alike digits and symbols) and refuses it if a folded word of
 * it is on `words`, or if `severe` appears anywhere in it, spaces and punctuation removed.
 *
 * Most entries go on `words`, matched as whole words, so innocent names that merely contain one
 * pass ("Scunthorpe", "Dickens", "Cocker"). `severe` is kept short: only entries that never occur
 * inside an innocent name. `tests/name-filter.test.ts` in `@fch/sim` holds the innocent names that
 * must always pass.
 *
 * Entries are lower case and written in ROT13, so the list doesn't read as a list of slurs to
 * anyone browsing the content.
 */

const Rot13Word = z.string().regex(/^[a-z]+$/, 'lower-case letters a-z only (ROT13)');

const NameFilterType = defineContentType(
  'name-filter',
  z.object({
    /** Refused as a whole word of the name (ROT13). */
    words: z.array(Rot13Word).min(1),
    /** Refused anywhere in the name, even inside another word (ROT13). Keep it short. */
    severe: z.array(Rot13Word).default([]),
  }),
  {
    check: (defs: readonly { id: string }[]): RuleViolation[] =>
      defs.length === 1
        ? []
        : [{ message: `Need exactly one name-filter definition, found ${defs.length}` }],
  },
);

export default NameFilterType;
export type NameFilterDef = ContentOf<typeof NameFilterType>;

/** ROT13 a word (it is its own inverse). */
export function rot13(word: string): string {
  return word.replace(/[a-z]/g, (ch) =>
    String.fromCharCode(((ch.charCodeAt(0) - 97 + 13) % 26) + 97),
  );
}
