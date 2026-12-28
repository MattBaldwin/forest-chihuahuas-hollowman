import { describe, expect, it } from 'vitest';
import {
  type NameBox,
  placeUseName,
  USE_NAME_GAP,
  USE_NAME_MIN,
  USE_NAME_PLAYER_GAP,
} from '../src/input/touch/touch-layout';

const crosses = (a: NameBox, b: NameBox) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * #393: the name beside Use keeps off the player's drawn body and off every other button.
 * Upright on a 390 × 844 phone.
 */
describe('placeUseName', () => {
  const view = { width: 390, height: 844 };
  const use = { left: 302, top: 735, right: 352, bottom: 785 };
  const max = 150;
  const short = { width: 90, height: 28 };
  const long = { width: 150, height: 28 };

  it('keeps its usual width with no player drawn, or none level with it', () => {
    expect(placeUseName(use, max, long, null, [], false, view)).toEqual({
      place: 'BESIDE',
      width: max,
    });
    const above = { left: 120, top: 300, right: 200, bottom: 640 };
    expect(placeUseName(use, max, long, above, [], false, view).place).toBe('BESIDE');
  });

  it('narrows to the room between Use and the player, so it wraps and never reaches them', () => {
    const player = { left: 118, top: 450, right: 196, bottom: 790 };
    const at = placeUseName(use, max, long, player, [], false, view);
    expect(at.place).toBe('BESIDE');
    const nameLeft = use.left - USE_NAME_GAP - at.width;
    expect(nameLeft).toBeGreaterThanOrEqual(player.right + USE_NAME_PLAYER_GAP);
    expect(at.width).toBeLessThan(max);
  });

  it('goes above Use when the room left is under the narrowest a name may be', () => {
    const player = { left: 200, top: 600, right: 280, bottom: 800 };
    const room = use.left - USE_NAME_GAP - (player.right + USE_NAME_PLAYER_GAP);
    expect(room).toBeLessThan(USE_NAME_MIN);
    // A name narrow enough to stand above Use clear of the player's shoulder ...
    const narrow = { width: 56, height: 28 };
    expect(placeUseName(use, max, narrow, player, [], false, view).place).toBe('ABOVE');
    // ... and one that would reach over it: nowhere.
    expect(placeUseName(use, max, short, player, [], false, view).place).toBe('NONE');
  });

  it('never above Use where a button is (the re-shoot: Feed in the fight arc, LIGHT above it)', () => {
    // The frame: Use (Feed) at 354–404 × 538–588 beside the player; LIGHT just above it.
    const feed = { left: 300, top: 520, right: 356, bottom: 576 };
    const light = { left: 302, top: 454, right: 352, bottom: 504 };
    const jump = { left: 302, top: 590, right: 352, bottom: 640 };
    const player = { left: 150, top: 380, right: 240, bottom: 720 };
    const at = placeUseName(feed, max, short, player, [light, jump], false, view);
    expect(at.place).toBe('NONE');
    // Without LIGHT there, above is clear of the player too, and taken.
    expect(placeUseName(feed, max, short, player, [jump], false, view).place).toBe('ABOVE');
  });

  it('beside Use only where no button is: else above, else nowhere', () => {
    // Dodge sits just left of Use: beside is blocked, above is clear.
    const dodge = { left: 200, top: 740, right: 250, bottom: 790 };
    expect(placeUseName(use, max, short, null, [dodge], false, view).place).toBe('ABOVE');
    const jump = { left: 302, top: 670, right: 352, bottom: 720 };
    expect(placeUseName(use, max, short, null, [dodge, jump], false, view).place).toBe('NONE');
  });

  it('whatever the place, its box crosses neither the player nor a button', () => {
    const buttons = [
      { left: 302, top: 600, right: 352, bottom: 650 },
      { left: 240, top: 760, right: 290, bottom: 810 },
    ];
    for (let x = 0; x <= 300; x += 10) {
      const player = { left: x, top: 400, right: x + 80, bottom: 790 };
      const at = placeUseName(use, max, long, player, buttons, false, view);
      if (at.place === 'NONE') continue;
      const w = Math.min(at.width, long.width);
      const box =
        at.place === 'BESIDE'
          ? {
              left: use.left - USE_NAME_GAP - w,
              top: 732,
              right: use.left - USE_NAME_GAP,
              bottom: 788,
            }
          : {
              left: use.right - w,
              top: use.top - USE_NAME_GAP - long.height,
              right: use.right,
              bottom: use.top - USE_NAME_GAP,
            };
      expect(crosses(box, player), `player at ${x}: ${at.place}`).toBe(false);
      for (const b of buttons) expect(crosses(box, b), `player at ${x}: ${at.place}`).toBe(false);
    }
  });

  it('left-handed, the same towards the other side', () => {
    const mirrored = { left: 38, top: 735, right: 88, bottom: 785 };
    const player = { left: 194, top: 450, right: 272, bottom: 790 };
    const at = placeUseName(mirrored, max, long, player, [], true, view);
    expect(at.place).toBe('BESIDE');
    expect(mirrored.right + USE_NAME_GAP + at.width).toBeLessThanOrEqual(
      player.left - USE_NAME_PLAYER_GAP,
    );
  });
});
