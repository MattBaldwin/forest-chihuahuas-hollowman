import { describe, expect, it } from 'vitest';
import { OFF_VIEW_WORDS, offViewSide } from '../src/camera/off-view';

/*
 * #397 blind review of 2ec8df25, must 8: "Camp fire" beside Use with no fire in view. Out of the
 * picture, the name says which way to turn.
 */
const T = Math.tan((60 * Math.PI) / 360) * (390 / 844); // a 60° camera, phone upright

describe('which way the thing Use acts on lies (#397 must 8)', () => {
  it('in front and inside the picture: nothing to add', () => {
    expect(offViewSide(0, -5, T)).toBeNull();
    expect(offViewSide(1, -5, T)).toBeNull();
  });
  it('in front but past the picture edge: that side', () => {
    expect(offViewSide(-3, -5, T)).toBe('LEFT');
    expect(offViewSide(3, -5, T)).toBe('RIGHT');
  });
  it('beside the camera: that side; behind it: behind you', () => {
    expect(offViewSide(-5, 0, T)).toBe('LEFT');
    expect(offViewSide(5, 0.5, T)).toBe('RIGHT');
    expect(offViewSide(0, 4, T)).toBe('BEHIND');
    expect(offViewSide(1, 4, T)).toBe('BEHIND');
    expect(offViewSide(-2, 3, T)).toBe('BEHIND');
  });
  it('words for each', () => {
    expect(Object.values(OFF_VIEW_WORDS)).toEqual(['behind you', 'to your left', 'to your right']);
  });
});
