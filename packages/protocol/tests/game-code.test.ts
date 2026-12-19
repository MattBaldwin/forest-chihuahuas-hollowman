import { describe, expect, it } from 'vitest';
import {
  GAME_CODE_ALPHABET,
  generateGameCode,
  isValidGameCode,
  joinPath,
  normalizeGameCode,
  parseGameCode,
  parseJoinPath,
} from '../src';

describe('game codes', () => {
  it('alphabet excludes ambiguous characters', () => {
    for (const c of '0O1IL') expect(GAME_CODE_ALPHABET).not.toContain(c);
    expect(GAME_CODE_ALPHABET).toHaveLength(31);
  });

  it.each(['ABCDEF', 'HJKMNP', '234567', 'ZZZZZZ', 'A2B3C4'])('accepts %s', (code) => {
    expect(isValidGameCode(code)).toBe(true);
  });

  it.each([
    '',
    'ABCDE',
    'ABCDEFG',
    'abcdef',
    'ABCDE0',
    'ABCDEO',
    'ABCDE1',
    'ABCDEI',
    'ABCDEL',
    'ABC DE',
  ])('rejects %j', (code) => {
    expect(isValidGameCode(code)).toBe(false);
  });

  it('normalizes case, whitespace and dashes', () => {
    expect(normalizeGameCode('  abc-def ')).toBe('ABCDEF');
    expect(normalizeGameCode('ab c\tdef')).toBe('ABCDEF');
    expect(parseGameCode('hjk-mnp')).toBe('HJKMNP');
  });

  it('does not remap ambiguous characters', () => {
    expect(normalizeGameCode('abcde0')).toBe('ABCDE0');
    expect(parseGameCode('abcdeo')).toBeNull();
    expect(parseGameCode('abcdel')).toBeNull();
  });

  it('generates valid codes from an index source', () => {
    let i = 0;
    const code = generateGameCode((n) => i++ % n);
    expect(code).toBe('ABCDEF');
    expect(isValidGameCode(generateGameCode((n) => n - 1))).toBe(true);
  });

  it('rejects an out-of-range index source', () => {
    expect(() => generateGameCode((n) => n)).toThrow(RangeError);
    expect(() => generateGameCode(() => 0.5)).toThrow(RangeError);
  });

  it('builds and parses share links', () => {
    expect(joinPath('ABCDEF')).toBe('/join/ABCDEF');
    expect(parseJoinPath('/join/abcdef')).toBe('ABCDEF');
    expect(parseJoinPath('/join/ABC-DEF/')).toBe('ABCDEF');
    expect(parseJoinPath('/join/ABC%20DEF')).toBe('ABCDEF');
    expect(parseJoinPath('/join/ABCDE0')).toBeNull();
    expect(parseJoinPath('/join/ABCDEF/extra')).toBeNull();
    expect(parseJoinPath('/lobby/ABCDEF')).toBeNull();
  });
});
