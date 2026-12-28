import { describe, expect, it } from 'vitest';
import { FIT_GAP, lowSpot, type Box } from '../src/ui/screens/downed/fit-between';

const box = (left: number, top: number, right: number, bottom: number): Box => ({
  left,
  top,
  right,
  bottom,
});
const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// The boxes an iPhone (390 × 844, 844 × 390) shows while down: the stick and Light.
const UP = { stick: box(28, 708, 142, 822), light: box(304, 464, 352, 512) };
const SIDE = { stick: box(50, 226, 172, 348), light: box(653, 224, 705, 276) };

describe('"You\'re down" low in the picture (#397 review)', () => {
  it('upright, keeps its width and rises just above the stick', () => {
    const card = box(24, 744, 366, 822);
    const spot = lowSpot(card, [UP.stick, UP.light], 390, 844);
    expect(spot).toEqual({ bottom: 844 - 708 + FIT_GAP });
    const bottom = 844 - (spot as { bottom: number }).bottom;
    const placed = box(24, bottom - 78, 366, bottom);
    for (const o of [UP.stick, UP.light]) expect(overlaps(placed, o)).toBe(false);
    // Low in the picture still: below the middle, under the downed player.
    expect(placed.top).toBeGreaterThan(844 * 0.6);
  });

  it('sideways, stays at the bottom between the stick and Light', () => {
    // An iPhone sideways: centred, the card is already clear of both.
    expect(lowSpot(box(212, 272, 632, 366), [SIDE.stick, SIDE.light], 844, 390)).toBeNull();
    // A smaller phone (667 × 375): Light keeps its margin from the right edge, and the card
    // narrows to the room between the two.
    const stick = box(50, 211, 172, 333);
    const light = box(476, 209, 528, 261);
    const card = box(123.5, 257, 543.5, 351);
    const spot = lowSpot(card, [stick, light], 667, 375) as { left: number; width: number };
    const placed = box(spot.left, card.top, spot.left + spot.width, card.bottom);
    for (const o of [stick, light]) expect(overlaps(placed, o)).toBe(false);
    expect(spot.width).toBeGreaterThanOrEqual(240);
  });

  it('moves nothing when nothing is in the way', () => {
    expect(lowSpot(box(24, 600, 366, 680), [UP.stick, UP.light], 390, 844)).toBeNull();
    expect(lowSpot(box(212, 272, 632, 366), [], 844, 390)).toBeNull();
  });
});
