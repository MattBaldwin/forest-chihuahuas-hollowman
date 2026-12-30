import { describe, expect, it } from 'vitest';
import { DEV_ARGS_MAX, DEV_LINE_MAX_LENGTH, parseDevLine, sanitizeDevCommand } from '../src';

describe('parseDevLine (#30)', () => {
  it('splits a line into a lowercase name and its words as typed', () => {
    expect(parseDevLine('  Phase   set NIGHT ')).toEqual({ name: 'phase', args: ['set', 'NIGHT'] });
    expect(parseDevLine('tp 10 -4.5')).toEqual({ name: 'tp', args: ['10', '-4.5'] });
    expect(parseDevLine('seed')).toEqual({ name: 'seed', args: [] });
  });

  it('rejects an empty line, a bad name, too many words or too long a line', () => {
    expect(parseDevLine('')).toBeNull();
    expect(parseDevLine('   ')).toBeNull();
    expect(parseDevLine('9lives')).toBeNull();
    expect(parseDevLine('__proto__')).toBeNull();
    expect(
      parseDevLine(
        `x ${Array(DEV_ARGS_MAX + 1)
          .fill('a')
          .join(' ')}`,
      ),
    ).toBeNull();
    expect(parseDevLine(`x ${'a'.repeat(DEV_LINE_MAX_LENGTH)}`)).toBeNull();
  });
});

describe('sanitizeDevCommand (#30)', () => {
  it('passes a well-formed payload, copying its arguments', () => {
    const args = ['set', 'DAY'];
    const out = sanitizeDevCommand({ name: 'phase', args });
    expect(out).toEqual({ name: 'phase', args: ['set', 'DAY'] });
    expect(out?.args).not.toBe(args);
  });

  it('refuses anything a client could send that is not one', () => {
    for (const bad of [
      null,
      'phase',
      { name: 'phase' },
      { name: 'Phase', args: [] },
      { name: 'toString', args: 'x' },
      { name: 'tp', args: [1, 2] },
      { name: 'tp', args: [''] },
      { name: 'tp', args: Array(DEV_ARGS_MAX + 1).fill('1') },
      { name: 'tp', args: ['a'.repeat(DEV_LINE_MAX_LENGTH)] },
    ]) {
      expect(sanitizeDevCommand(bad)).toBeNull();
    }
  });
});
