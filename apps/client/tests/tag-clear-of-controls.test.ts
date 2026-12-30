import { describe, expect, it } from 'vitest';
import { placeTag, type TagLayout } from '../src/camera/tag-place';

/**
 * #397, the supervisor on #327's blind review: sideways, waking at camp, the "Camp fire" tag stood
 * half under LIGHT. Wherever its object is drawn, a placed tag keeps off every control; where no
 * spot is clear there is no tag at all (Use names the thing, the edge form of point 4), never one
 * cut off by a button. The boxes are the controls as drawn on an 844 x 390 phone, sideways, read
 * from the build just after waking (Use, Jump, Light, Crouch, the stick).
 */
const SIDEWAYS = { width: 844, height: 390 };
const CONTROLS = [
  { left: 739, top: 285, right: 817, bottom: 363 }, // Use
  { left: 778, top: 218, right: 830, bottom: 270 }, // Jump
  { left: 653, top: 224, right: 705, bottom: 276 }, // Light
  { left: 12, top: 190, right: 66, bottom: 244 }, // Crouch
  { left: 50, top: 226, right: 172, bottom: 348 }, // the stick's ring
];
const overlaps = (
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

describe('a tag never stands under a control (#397, "Camp fire" under LIGHT)', () => {
  const layout: TagLayout = {
    ...SIDEWAYS,
    crosshairY: 160,
    portrait: false,
    touch: true,
    keepClear: CONTROLS,
    player: { left: 340, top: 230, right: 400, bottom: 390 },
    safe: { top: 0, right: 0, bottom: 0, left: 0 },
  };
  const size = { width: 96, height: 30 };

  it('for an object anywhere on screen, of any size, with or without its ring', () => {
    let placed = 0;
    for (const w of [24, 60, 140])
      for (let x = 0; x <= SIDEWAYS.width - w; x += 20)
        for (let y = 60; y <= SIDEWAYS.height - 20; y += 20) {
          const target = { left: x, top: y - w / 2, right: x + w, bottom: y };
          for (const ring of [null, { x: x + w / 2, y, rx: w / 2 + 6, ry: w / 5 + 4 }]) {
            const spot = placeTag(target, { ...layout, ring }, size);
            if (!spot) continue;
            placed++;
            const box = {
              left: spot.left,
              top: spot.top,
              right: spot.left + spot.width,
              bottom: spot.top + spot.height,
            };
            for (const c of CONTROLS)
              expect(overlaps(box, c), JSON.stringify({ target, box, c })).toBe(false);
          }
        }
    expect(placed).toBeGreaterThan(500);
  });

  it('the camp fire under the stick, the chopping block beside LIGHT: no tag under LIGHT', () => {
    for (const target of [
      { left: 60, top: 250, right: 230, bottom: 390 },
      { left: 480, top: 240, right: 560, bottom: 290 },
      { left: 600, top: 230, right: 700, bottom: 300 },
    ]) {
      const spot = placeTag(target, layout, size);
      if (!spot) continue;
      const box = {
        left: spot.left,
        top: spot.top,
        right: spot.left + spot.width,
        bottom: spot.top + spot.height,
      };
      expect(overlaps(box, CONTROLS[2]!)).toBe(false);
    }
  });
});

describe('a teammate the camera has faded: Use names them, no tag over the body (#397, point 3)', () => {
  it('names them on Use whatever the tag and the ring', async () => {
    const { tagForSeen } = await import('../src/camera/tag-hold');
    const spot = placeTag(
      { left: 380, top: 120, right: 470, bottom: 300 },
      {
        width: 844,
        height: 390,
        crosshairY: 160,
        portrait: false,
        touch: true,
        keepClear: CONTROLS,
        safe: { top: 0, right: 0, bottom: 0, left: 0 },
      },
      { width: 96, height: 30 },
    );
    expect(spot).not.toBeNull();
    for (const ring of [true, false]) {
      expect(tagForSeen({ spot, nameOnUse: false }, ring, true)).toEqual({
        spot: null,
        nameOnUse: true,
      });
      // Seen: as before (the tag names them; Use only once the tag is lost, with the ring).
      expect(tagForSeen({ spot, nameOnUse: false }, ring, false)).toEqual({
        spot,
        nameOnUse: false,
      });
      expect(tagForSeen({ spot: null, nameOnUse: true }, ring, false).nameOnUse).toBe(ring);
    }
  });
});
