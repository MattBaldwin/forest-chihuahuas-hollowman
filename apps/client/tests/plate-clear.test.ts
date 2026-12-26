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

describe('sideways with the player down too, the body gives way before the cards (#296 round 9)', () => {
  // The round 9 frame, 844 x 390 with 47 pt insets at the sides and 21 at the foot: "You're
  // down", the health card, the clock and its buttons, the stick, Light and a dim-drawn Use.
  const SW = 844;
  const SH = 390;
  const half = 123.5;
  const sideBounds: ClearBox = {
    left: half + 8,
    right: SW - half - 8,
    top: 17 + 8,
    bottom: SH - 17 - 8,
  };
  const far = 1e4;
  const hard: ClearBox[] = [
    { left: -far, top: -far, right: 47, bottom: far },
    { left: SW - 47, top: -far, right: far, bottom: far },
    { left: -far, top: SH - 21, right: far, bottom: far },
    { left: 212, top: 72, right: 632, bottom: 164 }, // You're down
    { left: 57, top: 24, right: 245, bottom: 66 }, // health
    { left: 646, top: 24, right: 787, bottom: 86 }, // clock
    { left: 659, top: 95, right: 787, bottom: 138 }, // pack, menu
    { left: 97, top: 205, right: 219, bottom: 327 }, // stick
    { left: 606, top: 203, right: 658, bottom: 255 }, // Light
    { left: 692, top: 264, right: 770, bottom: 342 }, // Use, drawn dim
  ];
  const body: ClearBox = { left: 340, top: 180, right: 450, bottom: 370 };
  const off = (x: number, y: number, b: ClearBox) =>
    x + half <= b.left || x - half >= b.right || y + 17 <= b.top || y - 17 >= b.bottom;

  it('no room clear of all, so it keeps off every card, control and inset, over the body', () => {
    const spot = clearPlateSpot(286, 150, half, 17, sideBounds, hard, [body]);
    for (const b of hard) expect(off(spot.x, spot.y, b), JSON.stringify(b)).toBe(true);
  });

  it('with room clear of the body too, it takes that', () => {
    const spot = clearPlateSpot(286, 150, half, 17, sideBounds, hard.slice(0, 5), [body]);
    for (const b of [...hard.slice(0, 5), body]) expect(off(spot.x, spot.y, b)).toBe(true);
  });
});
