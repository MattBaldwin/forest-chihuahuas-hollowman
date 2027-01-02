import { describe, expect, it } from 'vitest';
import { placeUseName, USE_NAME_GAP, USE_NAME_SLIDE_GAP } from '../src/input/touch/touch-layout';

/*
 * #397 gate on 1f5dc754, 667×375 armed by the fire (the e2e's frame): beside Use lay the fire's
 * ring, and flush over Use the arc's next button stood over its inner corner, so the name went
 * nowhere and, with no tag by the fire, nothing named it. Above Use it now slides inward while it
 * still covers Use's middle.
 */
const use = { left: 429.03, top: 262.05, right: 485.03, bottom: 318.05 };
const natural = { width: 76, height: 30 };
const player = { left: 250.49, top: 173.35, right: 307.91, bottom: 338.43 };
const ring = { left: 226.25, top: 266.77, right: 364.52, bottom: 313.47 };
const arc = { left: 476.02, top: 208.95, right: 528.02, bottom: 260.95 };
const others = [
  { left: 559, top: 267, right: 643, bottom: 351 },
  { left: 600.95, top: 203.11, right: 652.95, bottom: 255.11 },
  { left: 492, top: 280, right: 550, bottom: 338 },
  { left: 12, top: 175, right: 66, bottom: 229 },
];
const view = { width: 667, height: 375 };
const crosses = (
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe('the name above Use slides inward past the next button', () => {
  it('is placed above Use, clear of every button and the ring, over Use’s middle', () => {
    const blocked = [...others, arc, ring];
    const at = placeUseName(use, 168, natural, player, blocked, false, view);
    expect(at.place).toBe('ABOVE');
    const right = use.right + (at.shift ?? 0);
    const box = {
      left: right - natural.width,
      top: use.top - USE_NAME_GAP - natural.height,
      right,
      bottom: use.top - USE_NAME_GAP,
    };
    for (const b of blocked) expect(crosses(box, b)).toBe(false);
    expect(arc.left - box.right, 'a gap from the button it slid from').toBeGreaterThanOrEqual(
      USE_NAME_SLIDE_GAP,
    );
    const centre = (use.left + use.right) / 2;
    expect(box.left).toBeLessThanOrEqual(centre);
    expect(box.right).toBeGreaterThanOrEqual(centre);
  });

  it('flush with Use when nothing stands there (no shift)', () => {
    const at = placeUseName(use, 168, natural, player, [...others, ring], false, view);
    expect(at.place).toBe('ABOVE');
    expect(at.shift ?? 0).toBe(0);
  });

  it('mirrored, it slides the other way', () => {
    const m = (b: typeof use) => ({ ...b, left: 667 - b.right, right: 667 - b.left });
    const blocked = [...others, arc, ring].map(m);
    const at = placeUseName(m(use), 168, natural, m(player), blocked, true, view);
    expect(at.place).toBe('ABOVE');
    expect(at.shift!).toBeGreaterThan(0);
  });
});
