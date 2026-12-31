import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { placeUseName } from '../src/input/touch/touch-layout';
import { circleOnBox } from '../src/state/tag-store';

/*
 * #397 review F, 11-pack-take upright: "Your pack" lay on the ring round the pack, and the
 * stick's resting ring lay across the pack. The name keeps off the ring (it is one of the boxes
 * it is placed clear of), and the resting stick ring fades where it lies on it.
 */
const crosses = (
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

describe('the name on Use and the ring round its thing (#397 review F)', () => {
  // An iPhone 13 upright, as in 11-pack-take: Use in the corner, the pack's ring to its left.
  const view = { width: 390, height: 844 };
  const use = { left: 287, top: 718, right: 369, bottom: 800 };
  const ring = { left: 70, top: 690, right: 232, bottom: 815 };

  it('without the ring among the blocked boxes, the name went beside Use, onto the ring (the frame)', () => {
    const at = placeUseName(use, 200, { width: 76, height: 28 }, null, [], false, view);
    expect(at.place).toBe('BESIDE');
    // Beside: right-aligned 8 px left of Use, level with it.
    const box = { left: use.left - 8 - at.width, right: use.left - 8, top: 745, bottom: 773 };
    expect(crosses(box, ring)).toBe(true);
  });

  it('with the ring blocked, the name is not put beside Use on it', () => {
    const at = placeUseName(use, 200, { width: 76, height: 28 }, null, [ring], false, view);
    expect(at.place).not.toBe('BESIDE');
  });

  it('the stick ring at rest touches the ring box: it fades', () => {
    expect(circleOnBox({ x: 85, y: 765, r: 58 }, ring)).toBe(true);
    expect(
      circleOnBox({ x: 85, y: 765, r: 58 }, { left: 300, top: 0, right: 380, bottom: 100 }),
    ).toBe(false);
  });

  it('the touch layer reads the ring for both (wired, not only defined)', () => {
    const src = readFileSync(new URL('../src/ui/touch/TouchControls.tsx', import.meta.url), 'utf8');
    expect(src.match(/namedRingBox\(\)/g)?.length).toBeGreaterThanOrEqual(2);
    const scene = readFileSync(new URL('../src/scenes/game-scene.ts', import.meta.url), 'utf8');
    expect(scene).toMatch(/setNamedRingBox\(ringBox\)/);
  });
});
