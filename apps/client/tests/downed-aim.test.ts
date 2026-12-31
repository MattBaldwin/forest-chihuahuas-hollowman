import { describe, expect, it } from 'vitest';
import { DOWNED_AIM_EDGE, downedTagAim } from '../src/camera/downed-aim';

const W = 844;
const H = 390;

describe('a revive card aims at the drawn body (#397 must 1)', () => {
  it('aims at a chest in plain view', () => {
    expect(downedTagAim({ x: 420, y: 300 }, W, H, [])).toBe('AIM');
  });

  it('names the teammate on Use when the chest is cut off by the edge', () => {
    // 15-fight-by-fire sideways: the teen lay at the bottom edge, under a Hollowed.
    expect(downedTagAim({ x: 430, y: H - DOWNED_AIM_EDGE + 4 }, W, H, [])).toBe('ON_USE');
    expect(downedTagAim({ x: 430, y: H + 40 }, W, H, [])).toBe('ON_USE');
    expect(downedTagAim({ x: 6, y: 200 }, W, H, [])).toBe('ON_USE');
    expect(downedTagAim(null, W, H, [])).toBe('ON_USE');
  });

  it('names the teammate on Use when someone standing covers the chest', () => {
    const hollowed = { left: 390, top: 230, right: 460, bottom: 380 };
    expect(downedTagAim({ x: 430, y: 330 }, W, H, [null, hollowed])).toBe('ON_USE');
    expect(downedTagAim({ x: 500, y: 330 }, W, H, [null, hollowed])).toBe('AIM');
  });
});
