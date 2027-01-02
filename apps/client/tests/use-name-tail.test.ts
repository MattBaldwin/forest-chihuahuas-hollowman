import { describe, expect, it } from 'vitest';
import {
  placeUseName,
  USE_NAME_GAP,
  USE_NAME_TAIL_INSET,
  useNameTail,
} from '../src/input/touch/touch-layout';

/*
 * #397 follow-up 8: slid inward above Use, "Camp fire" stood by LIGHT and read as LIGHT's name.
 * A tail from the name's foot points down at Use's middle, so the name reads as Use's.
 */
describe('the tail under the name above Use (#397 follow-up 8)', () => {
  it('flush over Use, the tail is over its middle', () => {
    expect(useNameTail(0, 64, 150)).toBe(32);
  });

  it("slid inward, the tail stays over Use's middle, nearer the name's outer side", () => {
    expect(useNameTail(-20, 64, 150)).toBe(12);
    expect(useNameTail(20, 64, 150)).toBe(12); // mirrored: the slide is to the right
  });

  it("never in the name's corners, at either end", () => {
    // Slid the whole way (the name's outer side on Use's middle): kept off the corner.
    expect(useNameTail(-32, 64, 150)).toBe(USE_NAME_TAIL_INSET);
    // A very wide Use under a short name: kept off the far corner.
    expect(useNameTail(0, 200, 60)).toBe(60 - USE_NAME_TAIL_INSET);
  });

  it('for every slide placeUseName gives, the tail stands over Use', () => {
    const use = { left: 700, top: 250, right: 764, bottom: 314 };
    const natural = { width: 120, height: 28 };
    const view = { width: 844, height: 390 };
    let slid = 0;
    for (let wall = 700; wall <= 764; wall += 2) {
      // Another button over Use's inner side, reaching `wall` across, pushes the name outward;
      // here from the right it pushes it left (the arc's next button standing over the corner).
      const blocked = [
        { left: wall, top: 150, right: 844, bottom: use.top - USE_NAME_GAP - 1 },
        // Beside Use (to its left) is taken, so the name goes above.
        { left: 0, top: use.top, right: use.left - 1, bottom: use.bottom },
      ];
      const at = placeUseName(use, 160, natural, null, blocked, false, view, false, () => 1);
      if (at.place !== 'ABOVE') continue;
      if (at.shift) slid++;
      const w = Math.min(natural.width, 160);
      const nameRight = use.right + (at.shift ?? 0);
      const tailX = nameRight - useNameTail(at.shift ?? 0, use.right - use.left, w);
      expect(tailX).toBeGreaterThanOrEqual(use.left);
      expect(tailX).toBeLessThanOrEqual(use.right);
    }
    expect(slid, 'some placements slid inward').toBeGreaterThan(5);
  });
});
