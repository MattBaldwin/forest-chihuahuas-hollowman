import { describe, expect, it } from 'vitest';
import {
  clearOfPlayer,
  DIAMOND_TIP,
  easeLift,
  overColumn,
  overPlayer,
  SIDE_CLEAR,
  type PlayerShape,
} from '../src/camera/foe-mark-place';

/*
 * #397 follow-up 2, the supervisor's gate (frame 581 upright): the diamond changed sides, from
 * right of the player to left, and eased across; the keep-out was judged on where it eased to, so
 * for one frame the drawn diamond stood 1.1 px inside the player's column. The keep-out now runs
 * on the drawn place, after the ease.
 */
const player: PlayerShape = {
  head: { x: 180, y: 300, r: 16 },
  body: { left: 148.3, right: 188, top: 314, bottom: 470 },
};
const c = overColumn(player);
const reach = DIAMOND_TIP + SIDE_CLEAR;
/** The foe's head mark, behind the player (the spot the slide is measured from). */
const spot = { x: 170, y: 330 };
const rightSide = { x: c.right + reach, y: 300 };
const leftSide = { x: c.left - reach, y: 300 };

/** Frames of the side change at `dtS` a frame: the drawn places, with or without the keep-out. */
function sideChange(dtS: number, keepOut: boolean): { x: number; y: number }[] {
  let slide = rightSide.x - spot.x;
  let lift = spot.y - rightSide.y;
  const drawn: { x: number; y: number }[] = [];
  for (let f = 0; f < Math.ceil(0.6 / dtS); f++) {
    slide = easeLift(slide, leftSide.x - spot.x, dtS);
    lift = easeLift(lift, spot.y - leftSide.y, dtS);
    let at = { x: spot.x + slide, y: spot.y - lift };
    if (keepOut) {
      at = clearOfPlayer(at, leftSide, player);
      slide = at.x - spot.x;
      lift = spot.y - at.y;
    }
    drawn.push(at);
  }
  return drawn;
}

describe('the diamond changing sides keeps off the player in every frame (#397 follow-up 2)', () => {
  for (const fps of [30, 60, 120, 144])
    it(`at ${fps} frames a second`, () => {
      // Without the keep-out on the drawn place, the ease crosses the column (the gate's slip).
      expect(sideChange(1 / fps, false).some((p) => overPlayer(p, player))).toBe(true);
      const drawn = sideChange(1 / fps, true);
      expect(drawn.filter((p) => overPlayer(p, player))).toEqual([]);
      // It still arrives at its new side.
      expect(drawn.at(-1)!.x).toBeCloseTo(leftSide.x, 0);
    });

  it('a long frame (a hitch) jumps clear too', () => {
    const drawn = sideChange(0.25, true);
    expect(drawn.filter((p) => overPlayer(p, player))).toEqual([]);
  });

  it('leaves a place that is clear, or a target inside the column, as it is', () => {
    const clear = { x: leftSide.x, y: 300 };
    expect(clearOfPlayer(clear, leftSide, player)).toBe(clear);
    const inside = { x: 170, y: 400 };
    expect(clearOfPlayer(inside, inside, player)).toBe(inside);
    expect(clearOfPlayer(inside, leftSide, null)).toBe(inside);
  });

  it('clears the least way: up over the column when the target is above it', () => {
    const above = { x: 170, y: c.top - reach };
    const at = clearOfPlayer({ x: 170, y: c.top + 4 }, above, player);
    expect(at.x).toBe(170);
    expect(overPlayer(at, player)).toBe(false);
  });
});
