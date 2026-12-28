import { describe, expect, it } from 'vitest';
import { aheadBesideGuide } from '../src/scenes/gathering/ahead';

describe('the name ahead and the guide marker (#393)', () => {
  it('is not said when the guide marker names the same thing', () => {
    expect(aheadBesideGuide('Supply crate', 'Supply crate')).toBeNull();
    expect(aheadBesideGuide('Supply crate', 'SUPPLY CRATE')).toBeNull();
  });
  it('is said when the guide marks something else, or nothing', () => {
    expect(aheadBesideGuide('Cooler', 'Supply crate')).toBe('Cooler');
    expect(aheadBesideGuide('Cooler', null)).toBe('Cooler');
    expect(aheadBesideGuide(null, 'Supply crate')).toBeNull();
  });
});
