import { describe, expect, it } from 'vitest';
import { placeReviveName, REVIVE_NAME_GAP, type NameBox } from '../src/input/touch/touch-layout';

/**
 * #397 rule 2: a lit REVIVE always names the teammate, directly by the button, never on or
 * between other controls: toward the middle level with it, else above, else below.
 */
const box = (left: number, top: number, w: number, h = w): NameBox => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});
const crosses = (a: NameBox, b: NameBox) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const size = { width: 86, height: 21 };

describe('where the name by a lit REVIVE goes', () => {
  it('upright, in the right-hand column: level with it, toward the middle', () => {
    const view = { width: 390, height: 844 };
    const use = box(304, 524, 50);
    const others = [box(304, 466, 50), box(304, 586, 50), box(304, 650, 50), box(288, 720, 84)];
    const at = placeReviveName(use, size, others, view);
    expect(at.place).toBe('SIDE');
    expect(at.box.right).toBeCloseTo(use.left - REVIVE_NAME_GAP);
    expect((at.box.top + at.box.bottom) / 2).toBeCloseTo((use.top + use.bottom) / 2);
  });

  it('sideways, LIGHT beside it: above, centred on it', () => {
    const view = { width: 844, height: 390 };
    const use = box(716, 217, 50);
    const others = [box(655, 225, 50), box(780, 220, 50), box(737, 283, 82), box(670, 296, 56)];
    const at = placeReviveName(use, size, others, view);
    expect(at.place).toBe('ABOVE');
    expect(at.box.bottom).toBeCloseTo(use.top - REVIVE_NAME_GAP);
    expect((at.box.left + at.box.right) / 2).toBeCloseTo((use.left + use.right) / 2);
  });

  it('with the side and above taken, below; never on a control while one place is free', () => {
    const view = { width: 844, height: 390 };
    const use = box(716, 150, 50);
    const others = [box(620, 150, 90, 50), box(700, 100, 90, 45)];
    const at = placeReviveName(use, size, others, view);
    expect(at.place).toBe('BELOW');
    for (const o of others) expect(crosses(at.box, o)).toBe(false);
  });

  it('every placement it picks is on screen and off the other controls, mirrored too', () => {
    const view = { width: 390, height: 844 };
    for (let x = 0; x <= 340; x += 20)
      for (let y = 30; y <= 780; y += 30) {
        const use = box(x, y, 50);
        const others = [box(x, y - 60, 50), box(x, y + 60, 50)];
        const at = placeReviveName(use, size, others, view);
        const b = at.box;
        const free = b.left >= 0 && b.top >= 0 && b.right <= view.width && b.bottom <= view.height;
        if (free) for (const o of others) expect(crosses(b, o)).toBe(false);
        // Never on the button itself.
        expect(crosses(b, use)).toBe(false);
      }
  });
});
