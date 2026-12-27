import { describe, expect, it } from 'vitest';
import { softHyphenate } from '../src/ui/screens/inventory/soft-hyphen';

const shown = (s: string) => s.replace(/\u00ad/g, '-');

describe('soft hyphens in long item names (#362)', () => {
  it('break a long word at the seam nearest its middle', () => {
    expect(shown(softHyphenate('Marshmallow'))).toBe('Marsh-mallow');
    expect(shown(softHyphenate('Flashlight Battery'))).toBe('Flash-light Battery');
  });
  it('leave short words, and words with no seam, whole', () => {
    expect(softHyphenate('Camp Jacket')).toBe('Camp Jacket');
    expect(softHyphenate('Splitting Maul')).toBe('Splitting Maul');
    expect(softHyphenate('Aaaaeeeeiiii')).toBe('Aaaaeeeeiiii');
  });
  it('never changes what is said, only where it may break', () => {
    for (const name of ['Marshmallow', 'Flashlight Battery', 'Lucky Acorn', 'Scrap Metal']) {
      expect(softHyphenate(name).replace(/\u00ad/g, '')).toBe(name);
    }
  });
});
