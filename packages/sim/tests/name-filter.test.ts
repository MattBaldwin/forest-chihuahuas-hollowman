import { NameFilterType, loadGameContent, rot13 } from '@fch/content';
import { NAME_MAX_LENGTH } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { checkName, createNameFilter, normaliseName } from '../src/chihuahua/names';

/*
 * Chihuahua names (#64): the server is the only judge. Plain substrings would refuse innocent
 * names, so most of the filter matches whole words and only a short severe list matches inside
 * words (owner decision). The innocent names below must always pass; extend them, never trim.
 */

const FILTER = createNameFilter(loadGameContent().all(NameFilterType)[0]!);
const check = (name: string, taken: string[] = []) => checkName(name, FILTER, taken);

/** Innocent names, including ones a plain substring filter would refuse. */
const INNOCENT = [
  'Scunthorpe',
  'Shitzu',
  'Dickens',
  'Cocker',
  'Hancock',
  'Assam',
  'Bass',
  'Cassie',
  'Therapist',
  'Penistone',
  'Sussex',
  'Analise',
  'Cumberland',
  'Titus',
  'Rapunzel',
  'Nazira',
  'Grape',
  'Spice',
  'Peanut',
  'Biscuit',
  'Mr. Wiggles',
  "O'Malley",
  'Mary-Jo',
  'St. Bernard',
  'Agent 47',
  'José',
  'Zoë',
  'Ægir',
  'Łucja',
  'Ñandú',
  '小虎',
  'Мишка',
  'Señor Snuggles',
  'Mohawk',
];

/** Refused forms, in ROT13 so the test reads clean: whole words, look-alikes, spelled out. */
const BLOCKED = [
  'fuvg',
  'Fu1g',
  'f u v g',
  'F.U.V.G',
  'Ovt Fuvg',
  'shpxsnpr',
  'SHPX',
  'Ze Shpxre',
  'a1ttre',
  'Uvgyre',
  'o1gpu',
  'Oîgpu',
  'p-h-a-g',
].map((n) =>
  n.replace(/[a-z]/gi, (ch) => {
    const base = ch <= 'Z' ? 65 : 97;
    return String.fromCharCode(((ch.charCodeAt(0) - base + 13) % 26) + base);
  }),
);

describe('chihuahua names (#64)', () => {
  it('lets innocent names through, even those containing a filtered word', () => {
    for (const name of INNOCENT) expect(check(name), name).toEqual({ ok: true, name });
  });

  it('refuses filtered words: whole words, look-alikes, accents, spelled out, severe inside words', () => {
    for (const name of BLOCKED)
      expect(check(name), rot13(name.toLowerCase())).toEqual({ ok: false, reason: 'BLOCKED' });
  });

  it('normalises: one space between words, trimmed, NFC', () => {
    expect(check('  Sir   Barks\tA  Lot ')).toEqual({ ok: true, name: 'Sir Barks A Lot' });
    // "é" as e + combining accent is stored as the one character.
    expect(check('Jose\u0301')).toEqual({ ok: true, name: 'José' });
    expect(normaliseName('\u00a0Rex\u00a0')).toBe('Rex');
  });

  it('refuses empty, long, odd characters, a leading non-letter and markup', () => {
    expect(check('   ')).toEqual({ ok: false, reason: 'EMPTY' });
    expect(check('a'.repeat(NAME_MAX_LENGTH))).toMatchObject({ ok: true });
    expect(check('a'.repeat(NAME_MAX_LENGTH + 1))).toEqual({ ok: false, reason: 'TOO_LONG' });
    // Counted in characters, not UTF-16 units.
    expect(check('小'.repeat(NAME_MAX_LENGTH))).toMatchObject({ ok: true });
    expect(check('x'.repeat(10_000))).toEqual({ ok: false, reason: 'TOO_LONG' });
    for (const bad of [
      '<b>Rex</b>',
      'Rex & Co',
      'Rex_1',
      '47 Agent',
      "'Rex",
      'Rex\u0000',
      'Rex😀',
      'a\u202eb',
    ]) {
      expect(check(bad), JSON.stringify(bad)).toEqual({ ok: false, reason: 'CHARACTERS' });
    }
    expect(checkName(42, FILTER, [])).toEqual({ ok: false, reason: 'INVALID_INTENT' });
  });

  it('refuses a name another member of the party has, ignoring case', () => {
    expect(check('Rex', ['Biscuit', 'REX'])).toEqual({ ok: false, reason: 'DUPLICATE' });
    expect(check('Rexy', ['Rex'])).toMatchObject({ ok: true });
  });
});
