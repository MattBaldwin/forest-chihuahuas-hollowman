import { describe, expect, it } from 'vitest';
import { MAX_DISPLAY_NAME_LENGTH, joinGamePath, normalizeDisplayName } from '../src';

describe('normalizeDisplayName', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeDisplayName('  Ada \t  Lovelace ')).toBe('Ada Lovelace');
  });
  it('strips control characters', () => {
    expect(normalizeDisplayName('Bo\u0000b\u0007')).toBe('Bob');
  });
  it('clips to the max length by code point', () => {
    const name = normalizeDisplayName('🐶'.repeat(40));
    expect(Array.from(name)).toHaveLength(MAX_DISPLAY_NAME_LENGTH);
  });
  it('falls back to a default for empty or non-string input', () => {
    expect(normalizeDisplayName('   ')).toBe('Camper');
    expect(normalizeDisplayName(42)).toBe('Camper');
    expect(normalizeDisplayName(undefined)).toBe('Camper');
  });
});

describe('joinGamePath', () => {
  it('encodes the code into the path', () => {
    expect(joinGamePath('ABC234')).toBe('/games/ABC234/join');
    expect(joinGamePath('a/b')).toBe('/games/a%2Fb/join');
  });
});
