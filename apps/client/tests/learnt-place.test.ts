import { describe, expect, it } from 'vitest';
import { LEARNT_GAP, overlaps, placeLearnt, type Box } from '../src/ui/screens/learnt-place';

const SIZE = { width: 160, height: 30 };
const box = (at: { left: number; top: number }): Box => ({
  left: at.left,
  top: at.top,
  right: at.left + SIZE.width,
  bottom: at.top + SIZE.height,
});
const grown = (b: Box): Box => ({
  left: b.left - LEARNT_GAP,
  top: b.top - LEARNT_GAP,
  right: b.right + LEARNT_GAP,
  bottom: b.bottom + LEARNT_GAP,
});

// From the round 10 frames (iPhone 13), in CSS px.
const upright = { width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } };
const uprightPack = { left: 238, top: 128, right: 280, bottom: 170 };
const uprightKeep: Box[] = [
  { left: 225, top: 57, right: 365, bottom: 118 }, // the clock card
  { left: 230, top: 124, right: 375, bottom: 174 }, // the pack and menu row
  { left: 187, top: 355, right: 211, bottom: 379 }, // the crosshair
  { left: 125, top: 455, right: 190, bottom: 645 }, // the player
  { left: 300, top: 430, right: 352, bottom: 482 }, // Light
];
const sideways = { width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } };
const sidewaysPack = { left: 650, top: 95, right: 692, bottom: 137 };
const sidewaysKeep: Box[] = [
  { left: 645, top: 8, right: 790, bottom: 84 }, // the clock card
  { left: 645, top: 91, right: 790, bottom: 141 }, // the pack and menu row
  { left: 290, top: 8, right: 560, bottom: 60 }, // a downed teammate's row
  { left: 408, top: 183, right: 432, bottom: 207 }, // the crosshair
  { left: 340, top: 175, right: 395, bottom: 345 }, // the player
  { left: 400, top: 220, right: 495, bottom: 248 }, // the name tag
];

describe('the learnt-recipes note (#296 round 11)', () => {
  for (const [name, view, pack, keep] of [
    ['upright', upright, uprightPack, uprightKeep],
    ['sideways', sideways, sidewaysPack, sidewaysKeep],
  ] as const) {
    it(`${name}: beside the pack, level with it, clear of everything`, () => {
      const at = placeLearnt(SIZE, view, pack, keep)!;
      expect(at).not.toBeNull();
      for (const k of keep) expect(overlaps(box(at), grown(k))).toBe(false);
      // On the pack's row (its middle within the note's height), left of it.
      const mid = (pack.top + pack.bottom) / 2;
      expect(at.top).toBeLessThanOrEqual(mid);
      expect(at.top + SIZE.height).toBeGreaterThanOrEqual(mid);
      expect(at.left + SIZE.width).toBeLessThanOrEqual(pack.left);
      // Inside the safe area.
      expect(at.left).toBeGreaterThanOrEqual(view.safe.left);
      expect(at.left + SIZE.width).toBeLessThanOrEqual(view.width - view.safe.right);
    });
  }

  it('with the pack row taken, under it; never on the cards or the player', () => {
    const keep = [...uprightKeep, { left: 0, top: 120, right: 240, bottom: 180 }];
    const at = placeLearnt(SIZE, upright, uprightPack, keep)!;
    expect(at).not.toBeNull();
    for (const k of keep) expect(overlaps(box(at), grown(k))).toBe(false);
    expect(at.top).toBeGreaterThanOrEqual(uprightPack.bottom);
  });

  it('keeps its spot while it stays clear, and leaves it once covered', () => {
    const held = { left: 20, top: 300 };
    expect(placeLearnt(SIZE, upright, uprightPack, uprightKeep, held)).toBe(held);
    const covered = [...uprightKeep, { left: 0, top: 290, right: 200, bottom: 340 }];
    const at = placeLearnt(SIZE, upright, uprightPack, covered, held)!;
    expect(at).not.toEqual(held);
    for (const k of covered) expect(overlaps(box(at), grown(k))).toBe(false);
  });

  it('nowhere clear: null, never over something', () => {
    const all = [{ left: 0, top: 0, right: 390, bottom: 844 }];
    expect(placeLearnt(SIZE, upright, uprightPack, all)).toBeNull();
  });

  it('without a pack button, the first clear spot from the top, near the middle', () => {
    const at = placeLearnt(SIZE, upright, null, uprightKeep)!;
    expect(at).not.toBeNull();
    for (const k of uprightKeep) expect(overlaps(box(at), grown(k))).toBe(false);
  });
});
