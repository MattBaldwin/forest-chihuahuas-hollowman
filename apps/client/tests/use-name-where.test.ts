import { describe, expect, it } from 'vitest';
import { useNameText } from '../src/ui/touch/TouchControls';

/*
 * #397 blind review of 2ec8df25, must 8: "Camp fire" stood beside Use with no fire in view
 * (15-fight-by-fire upright, 15-fight-fire-behind both ways). Out of the picture, the name says
 * which way it lies; in view it is the name alone.
 */
describe('the name beside Use says which way its thing lies (#397 must 8)', () => {
  it('out of the picture: the name and the way', () => {
    expect(useNameText('Camp fire', true, 'BEHIND')).toBe('Camp fire · behind you');
    expect(useNameText('Camp fire', true, 'LEFT')).toBe('Camp fire · to your left');
    expect(useNameText('Camp fire', true, 'RIGHT')).toBe('Camp fire · to your right');
  });
  it('in view: the name alone; not on Use, or nothing named: no words', () => {
    expect(useNameText('Camp fire', true, null)).toBe('Camp fire');
    expect(useNameText('Camp fire', false, 'BEHIND')).toBeNull();
    expect(useNameText(null, true, 'BEHIND')).toBeNull();
  });
});
