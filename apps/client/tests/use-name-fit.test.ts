import { describe, expect, it } from 'vitest';
import { fitUseName, widestLine } from '../src/ui/touch/use-name-fit';

describe('the name beside Use hugs its words (#393)', () => {
  it('one line when it fits, tighter padding before wrapping, then wraps', () => {
    expect(fitUseName(80, 96)).toBe('ONE_LINE');
    expect(fitUseName(100, 96)).toBe('TIGHT');
    expect(fitUseName(130, 96)).toBe('WRAP');
  });

  it('a wrapped box is as wide as its widest line, not its room', () => {
    // "Loose / Stones" wrapped in a 96 px room: lines of 41 and 47 px.
    const rects = [
      { left: 210, right: 251, top: 400 },
      { left: 210, right: 257, top: 417.4 },
    ];
    expect(widestLine(rects)).toBe(47);
  });

  it('pieces on one line join into one width', () => {
    const rects = [
      { left: 10, right: 40, top: 5 },
      { left: 43, right: 70, top: 5.3 },
    ];
    expect(widestLine(rects)).toBe(60);
  });
});
