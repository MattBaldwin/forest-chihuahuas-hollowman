import { describe, expect, it } from 'vitest';
import { TEAMMATE_FLOOR, easeOpacity, teammateOpacity } from '../src/camera/teammate-fade';

const eye = { x: 0, y: 2.2, z: 4 };
const player = { x: 0, y: 0, z: 0 };
const at = (x: number, z: number) => teammateOpacity({ x, y: 0, z }, eye, player);

describe('teammates in the way of the view (#310)', () => {
  it('fade close to the camera, and between it and the player', () => {
    expect(at(-1.4, 3)).toBeCloseTo(TEAMMATE_FLOOR, 2);
    expect(at(0.1, 1.5)).toBeCloseTo(TEAMMATE_FLOOR, 2);
  });
  it('fade further off in a fight, where the camera stands back', () => {
    const back = { x: 1.5, y: 3, z: 5.5 };
    const mate = { x: -1.2, y: 0, z: 2.6 };
    expect(teammateOpacity(mate, back, player)).toBe(1);
    expect(teammateOpacity(mate, back, player, true)).toBeLessThan(0.3);
    expect(teammateOpacity({ x: 1.3, y: 0, z: 0 }, back, player, true)).toBe(1);
  });
  it('stay solid beside and beyond the player', () => {
    expect(at(1.2, 0)).toBe(1);
    expect(at(-1, -1.5)).toBe(1);
    expect(at(0.3, -2)).toBe(1);
  });
  it('come and go smoothly, and end exactly solid', () => {
    let o = 1;
    o = easeOpacity(o, TEAMMATE_FLOOR, 1 / 60);
    expect(o).toBeGreaterThan(0.8);
    for (let i = 0; i < 60; i++) o = easeOpacity(o, 1, 1 / 60);
    expect(o).toBe(1);
  });
});
