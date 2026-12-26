import { describe, expect, it } from 'vitest';
import { clearPlateSpot, type ClearBox } from '../src/comms/ping-markers';

// An upright phone, 390 x 844; a plate 250 wide and 34 tall, its centre's limits inside the edge.
const W = 390;
const H = 844;
const HALF_W = 125;
const HALF_H = 17;
const bounds: ClearBox = {
  left: HALF_W + 10,
  right: W - HALF_W - 10,
  top: HALF_H + 10,
  bottom: H - HALF_H - 10,
};
const player: ClearBox = { left: 150, right: 230, top: 440, bottom: 650 };
const stick: ClearBox = { left: 20, right: 150, top: 660, bottom: 800 };
const attack: ClearBox = { left: 280, right: 370, top: 680, bottom: 790 };

const overlaps = (x: number, y: number, b: ClearBox) =>
  x + HALF_W > b.left && x - HALF_W < b.right && y + HALF_H > b.top && y - HALF_H < b.bottom;

describe('a downed teammate plate keeps off the player and the controls (#296 round 8 review)', () => {
  it('stays where it is when nothing is under it', () => {
    expect(clearPlateSpot(195, 300, HALF_W, HALF_H, bounds, [player, stick])).toEqual({
      x: 195,
      y: 300,
    });
  });

  it('across the player upright, it moves off them and off the controls, whole on screen', () => {
    const spot = clearPlateSpot(195, 573, HALF_W, HALF_H, bounds, [player, stick, attack]);
    for (const b of [player, stick, attack]) expect(overlaps(spot.x, spot.y, b)).toBe(false);
    expect(spot.x - HALF_W).toBeGreaterThanOrEqual(10);
    expect(spot.x + HALF_W).toBeLessThanOrEqual(W - 10);
    expect(spot.y - HALF_H).toBeGreaterThanOrEqual(10);
    expect(spot.y + HALF_H).toBeLessThanOrEqual(H - 10);
  });

  it('prefers lower when lower is clear', () => {
    const spot = clearPlateSpot(195, 600, HALF_W, HALF_H, bounds, [player]);
    expect(spot.y).toBeGreaterThan(650);
  });

  it('a plate pushed past the edge is brought back whole', () => {
    const spot = clearPlateSpot(-40, 900, HALF_W, HALF_H, bounds, []);
    expect(spot).toEqual({ x: bounds.left, y: bounds.bottom });
  });
});
