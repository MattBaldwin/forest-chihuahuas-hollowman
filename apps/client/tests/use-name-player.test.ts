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

/**
 * #397, the people lane on playable 7: sideways and armed, at the start by the fire, "Camp fire"
 * sat centred over Feed by CSS alone and ran under LIGHT. The buttons as a debug build gave them
 * (844 × 390 and 667 × 375); the name now goes through `placeUseName` there too.
 */
describe('placeUseName sideways, armed, by the fire', () => {
  const box = ([left, top, right, bottom]: readonly [number, number, number, number]): NameBox => ({
    left,
    top,
    right,
    bottom,
  });
  const phones = [
    {
      view: { width: 844, height: 390 },
      use: box([606, 277, 662, 333]),
      others: [
        box([742.3, 288.3, 813.7, 359.7]),
        box([778, 218.1, 830, 270.1]),
        box([673.3, 299.4, 722.6, 348.7]),
        box([12, 190, 66, 244]),
        box([653, 224, 705, 276]),
      ],
      light: box([653, 224, 705, 276]),
    },
    {
      view: { width: 667, height: 375 },
      use: box([429, 262, 485, 318]),
      others: [
        box([565.3, 273.3, 636.7, 344.7]),
        box([601, 203.1, 653, 255.1]),
        box([496.4, 284.4, 545.7, 333.7]),
        box([12, 175, 66, 229]),
        box([476, 209, 528, 261]),
      ],
      light: box([476, 209, 528, 261]),
    },
  ];
  const max = 150;
  /** The box the name gets for a place, as the CSS draws it. */
  const drawn = (
    use: NameBox,
    at: { place: string; width: number; shift?: number },
    n: { width: number; height: number },
  ) => {
    const w = Math.min(at.width, n.width);
    // Above, slid inward by `shift` where the next button stands over Use's corner (#397 gate).
    const dx = at.shift ?? 0;
    if (at.place === 'BESIDE') {
      const mid = (use.top + use.bottom) / 2;
      return {
        left: use.left - USE_NAME_GAP - w,
        top: mid - n.height / 2,
        right: use.left - USE_NAME_GAP,
        bottom: mid + n.height / 2,
      };
    }
    return {
      left: use.right - w + dx,
      top: use.top - USE_NAME_GAP - n.height,
      right: use.right + dx,
      bottom: use.top - USE_NAME_GAP,
    };
  };

  for (const { view, use, others, light } of phones) {
    for (const [label, n] of [
      ['Camp fire', { width: 76, height: 30 }],
      ['Camp fire · 12 min left', { width: 141, height: 30 }],
      ['a name at the widest', { width: 150, height: 46 }],
    ] as const) {
      it(`${view.width}×${view.height}, "${label}": never on another button`, () => {
        // What CSS alone drew: centred over Use, crossing LIGHT.
        const mid = (use.left + use.right) / 2;
        const old = {
          left: mid - n.width / 2,
          top: use.top - USE_NAME_GAP - n.height,
          right: mid + n.width / 2,
          bottom: use.top - USE_NAME_GAP,
        };
        expect(crosses(old, light)).toBe(true);
        for (const player of [
          null,
          { left: view.width / 2 - 30, top: 150, right: view.width / 2 + 30, bottom: 330 },
        ]) {
          const at = placeUseName(use, max, n, player, others, false, view);
          if (at.place === 'NONE') continue;
          const b = drawn(use, at, n);
          for (const o of others) expect(crosses(b, o)).toBe(false);
          if (player) expect(crosses(b, player)).toBe(false);
          expect(b.left).toBeGreaterThanOrEqual(0);
        }
        // With no one in the way it is shown, beside Use.
        expect(placeUseName(use, max, n, null, others, false, view).place).toBe('BESIDE');
      });
    }
  }
});

describe('placeUseName, one line (#397 point B: a teammate to revive)', () => {
  const view = { width: 390, height: 844 };
  const use = { left: 302, top: 735, right: 352, bottom: 785 };
  const max = 150;
  const teen = { width: 132, height: 28 };

  it('never wraps: beside at its natural width, else above, else not at all', () => {
    // Room beside for a wrapped name only: above, on one line.
    const player = { left: 118, top: 450, right: 196, bottom: 790 };
    expect(placeUseName(use, max, teen, player, [], false, view).place).toBe('BESIDE');
    const at = placeUseName(use, max, teen, player, [], false, view, true);
    expect(at.place).toBe('ABOVE');
    // Room beside on one line: beside.
    expect(placeUseName(use, max, teen, null, [], false, view, true).place).toBe('BESIDE');
  });

  it('keeps off a stem given as a box to keep clear of', () => {
    // The stem a few px wide, standing beside Use where the name would go.
    const stem = { left: 184, top: 600, right: 196, bottom: 800 };
    const at = placeUseName(use, max, teen, null, [stem], false, view, true);
    expect(at.place).toBe('ABOVE');
    const above = { left: use.right - teen.width, top: use.top - USE_NAME_GAP - teen.height };
    expect(
      crosses({ ...above, right: above.left + teen.width, bottom: above.top + teen.height }, stem),
    ).toBe(false);
  });
});
