import { rot13, type NameFilterDef } from '@fch/content';
import { NAME_MAX_LENGTH, type RecruitRefusal } from '@fch/protocol';

/*
 * Names players give their chihuahuas (#64). Other players see them, so the server alone decides
 * whether one is allowed; clients only show the answer and draw names as plain text.
 *
 * A name is normalised first (Unicode NFC, runs of spaces to one, trimmed), then must:
 * - have 1 to NAME_MAX_LENGTH characters (code points);
 * - use only letters in any script, digits, spaces, apostrophes, hyphens and full stops, and
 *   start with a letter;
 * - not match another member of the same party, ignoring case;
 * - pass the content's name filter (see `NameFilterType`).
 */

/** Look-alike digits and symbols, read as the letter they stand for. */
const LOOKALIKES: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
  '@': 'a',
  $: 's',
  '!': 'i',
  '|': 'l',
};

/** A name as stored and shown: NFC, single spaces, trimmed. */
export function normaliseName(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

/** Lower case, accents removed, look-alikes read as letters. */
function fold(text: string): string {
  return [...text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()]
    .map((ch) => LOOKALIKES[ch] ?? ch)
    .join('');
}

const ALLOWED = /^\p{L}[\p{L}\p{N} '.-]*$/u;

export interface NameFilter {
  /** Whether the filter refuses `name` (already normalised). */
  blocks(name: string): boolean;
}

export function createNameFilter(def: Pick<NameFilterDef, 'words' | 'severe'>): NameFilter {
  const words = new Set(def.words.map(rot13));
  const severe = def.severe.map(rot13);
  return {
    blocks(name) {
      const folded = fold(name);
      // Whole words, split at anything that is not a letter.
      const tokens = folded.split(/[^\p{L}]+/u).filter((t) => t.length > 0);
      if (tokens.some((t) => words.has(t))) return true;
      // Spelled out a letter at a time ("f u c k", "s.h.i.t"): the run of single letters, joined.
      let run = '';
      for (const t of [...tokens, '']) {
        if (t.length === 1) run += t;
        else {
          if (run.length > 1 && words.has(run)) return true;
          run = '';
        }
      }
      // Severe entries anywhere, with everything but letters removed.
      const squashed = tokens.join('');
      return severe.some((s) => squashed.includes(s));
    },
  };
}

/**
 * Check a name for a party: the normalised name, or why it is refused. `taken` holds the names
 * of the party's other members.
 */
export function checkName(
  raw: unknown,
  filter: NameFilter,
  taken: readonly string[],
): { ok: true; name: string } | { ok: false; reason: RecruitRefusal } {
  if (typeof raw !== 'string') return { ok: false, reason: 'INVALID_INTENT' };
  // Refuse absurd payloads before any Unicode work on them.
  if (raw.length > NAME_MAX_LENGTH * 8) return { ok: false, reason: 'TOO_LONG' };
  const name = normaliseName(raw);
  if (name.length === 0) return { ok: false, reason: 'EMPTY' };
  if ([...name].length > NAME_MAX_LENGTH) return { ok: false, reason: 'TOO_LONG' };
  if (!ALLOWED.test(name)) return { ok: false, reason: 'CHARACTERS' };
  const lower = name.toLocaleLowerCase('en');
  if (taken.some((t) => t.toLocaleLowerCase('en') === lower)) {
    return { ok: false, reason: 'DUPLICATE' };
  }
  if (filter.blocks(name)) return { ok: false, reason: 'BLOCKED' };
  return { ok: true, name };
}
