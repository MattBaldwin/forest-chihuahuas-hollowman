import { describe, expect, it } from 'vitest';
import { buildNodeGeometry } from '../src/scenes/gathering/node-geometry';
import { drawnShape } from '../src/scenes/gathering/drawn-shape';
import { gameContent } from '../src/content';
import { ResourceNodeType } from '@fch/content';
import {
  AIM_CLEAR,
  placeTag,
  TAG_GAPS,
  tagObstacles,
  tagPath,
  type TagLayout,
} from '../src/camera/tag-place';

/*
 * The interact name tag (#296 round 3): tied to its object, 12 to 20 pt above its drawn outline,
 * clear of the crosshair, the player, the path ahead upright and the touch buttons.
 */

const SIZE = { width: 110, height: 28 };
const side: TagLayout = { width: 844, height: 390, crosshairY: 160, portrait: false, touch: true };
const up: TagLayout = {
  width: 390,
  height: 844,
  crosshairY: 330,
  portrait: true,
  touch: true,
  player: { left: 170, top: 440, right: 220, bottom: 600 },
};
const overlaps = (
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const box = (s: { left: number; top: number; width: number; height: number }) => ({
  left: s.left,
  top: s.top,
  right: s.left + s.width,
  bottom: s.top + s.height,
});

describe('the tag sits on its object', () => {
  it('12 to 20 pt above the drawn top, centred, with a short tail', () => {
    const target = { left: 560, top: 250, right: 660, bottom: 320 };
    const s = placeTag(target, side, SIZE)!;
    expect(s.kind).toBe('ABOVE');
    const gap = target.top - (s.top + s.height);
    expect(gap).toBeGreaterThanOrEqual(12);
    expect(gap).toBeLessThanOrEqual(20);
    expect(gap).toBe(TAG_GAPS[0]);
    expect(s.left + s.width / 2).toBeCloseTo(610);
    expect(s.pointer).toBe('TAIL');
  });

  it('never covers the crosshair: it slides aside, with a pointer leading back', () => {
    // A pile right under the crosshair (sideways, the review's 1266,585 at 2x).
    const target = { left: 380, top: 200, right: 460, bottom: 260 };
    const s = placeTag(target, side, SIZE)!;
    const aim = {
      left: 422 - AIM_CLEAR,
      top: 160 - AIM_CLEAR,
      right: 422 + AIM_CLEAR,
      bottom: 160 + AIM_CLEAR,
    };
    expect(overlaps(box(s), aim)).toBe(false);
    expect(['SHIFTED', 'BESIDE_RIGHT', 'BESIDE_LEFT', 'BELOW']).toContain(s.kind);
    // Still at the same height above it when only slid.
    if (s.kind === 'SHIFTED') expect(target.top - (s.top + s.height)).toBe(TAG_GAPS[0]);
  });

  it('upright, keeps off the player and the path ahead (#273)', () => {
    // A pile on the path just ahead of the player.
    const target = { left: 160, top: 400, right: 230, bottom: 445 };
    const s = placeTag(target, up, SIZE)!;
    for (const o of tagObstacles(target, up)) expect(overlaps(box(s), o)).toBe(false);
    // Its height above the object is kept when it only slides out of the lane.
    expect(s.kind).toBe('SHIFTED');
    expect(s.pointer).toBe('LEADER');
  });

  it('keeps clear of the touch buttons', () => {
    const keepClear = [{ left: 700, top: 220, right: 790, bottom: 310 }];
    const target = { left: 700, top: 300, right: 780, bottom: 350 };
    const s = placeTag(target, { ...side, keepClear }, SIZE)!;
    expect(overlaps(box(s), { left: 692, top: 212, right: 798, bottom: 318 })).toBe(false);
  });

  it('holds a fallback spot while the spot above is taken, then goes back above', () => {
    const target = { left: 380, top: 200, right: 460, bottom: 260 };
    const first = placeTag(target, side, SIZE)!;
    const again = placeTag({ ...target, left: 381, right: 461 }, side, SIZE, first.kind)!;
    expect(again.kind).toBe(first.kind);
    const clearNow = placeTag(
      { left: 560, top: 250, right: 660, bottom: 320 },
      side,
      SIZE,
      first.kind,
    )!;
    expect(clearNow.kind).toBe('ABOVE');
  });

  it('is gone with nothing on screen', () => {
    expect(placeTag(null, side, SIZE)).toBeNull();
    expect(placeTag({ left: -200, top: 10, right: -100, bottom: 50 }, side, SIZE)).toBeNull();
  });

  it('draws the box and its pointer as one closed outline', () => {
    const s = placeTag({ left: 560, top: 250, right: 660, bottom: 320 }, side, SIZE)!;
    const d = tagPath(s);
    expect(d.match(/M/g)).toHaveLength(1);
    expect(d.trim().endsWith('Z')).toBe(true);
    const lead = tagPath({
      ...s,
      aimX: s.left + s.width + 60,
      aimY: s.top + 10,
      pointer: 'LEADER',
    });
    expect(lead.match(/M/g)).toHaveLength(1);
    expect(lead).toContain(`${s.left + s.width + 60} `);
  });
});

describe("the tag measures the model's drawn outline (#296 round 3)", () => {
  it('a low pile is lower than the old cylinder guess', () => {
    const def = gameContent().require(ResourceNodeType, 'resource-node.deadfall-pile');
    const shape = drawnShape(buildNodeGeometry(def));
    expect(shape.height).toBeGreaterThan(0.1);
    // The old bounds were 0.7 × the size; the pile as drawn is well under that.
    expect(shape.height).toBeLessThan(0.7);
    expect(shape.radius).toBeGreaterThan(0.1);
    expect(shape.radius).toBeLessThan(0.7);
    expect(shape.points.length % 3).toBe(0);
  });
});
