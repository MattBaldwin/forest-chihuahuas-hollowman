import { describe, expect, it } from 'vitest';
import {
  ENEMY_FLOOR,
  EnemyFade,
  TEAMMATE_FLOOR,
  easeOpacity,
  enemyOpacity,
  teammateOpacity,
} from '../src/camera/teammate-fade';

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

describe('enemies in the way of the view (#310)', () => {
  // Upright, in a fight: high, behind and a little aside.
  const up = { x: 0.4, y: 2.9, z: 3.8 };
  const foe = (x: number, z: number, { height = 1.8, down = false, eye: from = up } = {}) =>
    enemyOpacity({ x, y: 0, z }, height, from, player, down);

  it('all but go between the camera and the player, never further', () => {
    expect(foe(0.15, 1.4)).toBeCloseTo(ENEMY_FLOOR, 2);
    expect(ENEMY_FLOOR).toBeCloseTo(0.35);
    for (let x = -3; x <= 3; x += 0.25)
      for (let z = -3; z <= 5; z += 0.25)
        expect(foe(x, z)).toBeGreaterThanOrEqual(ENEMY_FLOOR - 1e-9);
  });
  it('stay solid beside and beyond the player, wherever they strike from', () => {
    for (const [x, z] of [
      [1.2, 0],
      [-1.2, 0],
      [0, -1.2],
      [0.9, 0.8],
      [-0.9, 0.8],
    ] as const)
      expect(foe(x, z)).toBe(1);
  });
  it('fade when their back is over the player and their feet are not', () => {
    const feet = { x: 1, y: 0, z: 1.6 };
    expect(enemyOpacity(feet, 2.2, up, player, false)).toBe(1);
    const chest = { x: 0.25, y: 1.3, z: 1.4 };
    expect(enemyOpacity(feet, 2.2, up, player, false, chest)).toBeCloseTo(ENEMY_FLOOR, 2);
  });
  it('fade when their head is over the head of the player, seen from above', () => {
    // A tall one beside the player, bent towards them: feet and back are clear of the line.
    const feet = { x: 1.2, y: 0, z: 0.6 };
    const chest = { x: 1, y: 1.6, z: 0.5 };
    const face = { x: 0, y: 1.35, z: -0.3 };
    const seen = (head: { x: number; y: number; z: number }) =>
      enemyOpacity(feet, 2.4, up, player, false, chest, head, face);
    expect(enemyOpacity(feet, 2.4, up, player, false, chest)).toBe(1);
    expect(seen({ x: 0.1, y: 1.75, z: 0.45 })).toBeCloseTo(ENEMY_FLOOR, 1);
    // Beside it in the picture, or level with it: nothing is hidden.
    expect(seen({ x: 0.85, y: 1.75, z: 0.45 })).toBe(1);
    expect(seen({ x: 0.25, y: 1.35, z: -0.35 })).toBe(1);
  });
  it('stay solid when they are too low to hide the player', () => {
    expect(foe(0.15, 1.4, { height: 0.7 })).toBe(1);
  });
  it('fade over a player who lies there, low ones too', () => {
    expect(foe(0.1, 0.9, { down: true })).toBeLessThan(0.6);
    // One knee-high hides them from right beside them, and no longer from a step away.
    expect(foe(0.05, 0.4, { height: 0.7, down: true })).toBeLessThan(0.75);
    expect(foe(0.05, 0.4, { height: 0.7 })).toBe(1);
  });
  it('fade within a metre of the camera, whichever side', () => {
    const low = { x: 0, y: 1.6, z: 3 };
    expect(foe(0.9, 3.2, { eye: low })).toBeCloseTo(ENEMY_FLOOR, 2);
    expect(foe(1.7, 3.2, { eye: low })).toBe(1);
  });
  it('go within 6 frames, and come back once they have been clear for 10', () => {
    const fade = new EnemyFade();
    for (let f = 0; f < 6; f++) fade.update(ENEMY_FLOOR, 1 / 30);
    expect(fade.opacity).toBeLessThan(ENEMY_FLOOR + 0.05);
    for (let f = 0; f < 9; f++) expect(fade.update(1, 1 / 30)).toBeLessThan(ENEMY_FLOOR + 0.05);
    for (let f = 0; f < 30; f++) fade.update(1, 1 / 30);
    expect(fade.opacity).toBe(1);
  });
  it('stay solid when their head only crosses the head of the player', () => {
    // As measured in a fight, frame by frame at 30 a second: what is left of the player in sight.
    for (const seen of [
      [1, 1, 0.71, 0.4, 0.81, 0.87, 1, 1],
      [1, 0.82, 0.53, 0.42, 0.41, 0.44, 0.53, 0.59, 0.62, 0.65, 0.83, 0.9],
      [1, 0.84, 0.56, 0.34, 0.48, 0.54, 0.67, 0.73, 0.75, 0.78, 0.91],
    ]) {
      const fade = new EnemyFade();
      for (const share of seen)
        expect(fade.update(ENEMY_FLOOR + (1 - ENEMY_FLOOR) * share, 1 / 30, true)).toBe(1);
    }
  });
  it('do not come back in the middle of their own blow', () => {
    const fade = new EnemyFade();
    for (let f = 0; f < 6; f++) fade.update(ENEMY_FLOOR, 1 / 30);
    for (let f = 0; f < 60; f++) expect(fade.update(1, 1 / 30, true)).toBe(ENEMY_FLOOR);
    for (let f = 0; f < 9; f++) expect(fade.update(1, 1 / 30)).toBe(ENEMY_FLOOR);
    for (let f = 0; f < 30; f++) fade.update(1, 1 / 30);
    expect(fade.opacity).toBe(1);
    // One who strikes from beside the player is solid, and stays so.
    for (let f = 0; f < 30; f++) expect(fade.update(1, 1 / 30, true)).toBe(1);
  });
  it('fade over the head of a player who lies there, not only over the hips', () => {
    const head = { x: 0.9, y: 0.2, z: 0.1 };
    const over = { x: 0.8, y: 0, z: 1 };
    const seen = (face?: typeof head) =>
      enemyOpacity(over, 2.6, up, player, true, { ...over, y: 1.6 }, { ...over, y: 2.3 }, face);
    expect(seen()).toBe(1);
    expect(seen(head)).toBeLessThan(ENEMY_FLOOR + 0.1);
    // A step to the side of it, nothing is hidden.
    expect(seen({ ...head, x: -0.9 })).toBe(1);
  });
  it('do not pulse as they sway in and out of the line', () => {
    const fade = new EnemyFade();
    for (let f = 0; f < 6; f++) fade.update(ENEMY_FLOOR, 1 / 30);
    // Eight frames clear, two in the way, over and over; and half in the way.
    for (let f = 0; f < 90; f++)
      expect(fade.update(f % 10 < 8 ? 1 : 0.4, 1 / 30), `${f}`).toBeLessThan(ENEMY_FLOOR + 0.05);
    const half = ENEMY_FLOOR + 0.59 * (1 - ENEMY_FLOOR);
    for (let f = 0; f < 90; f++) expect(fade.update(half, 1 / 30)).toBeLessThan(ENEMY_FLOOR + 0.05);
  });
  it('stay solid while they stand close and hide nothing', () => {
    // As measured in a fight (a Bark Skin, 2.6 m): its back and head beside the player's, in reach.
    const eye = { x: 0, y: 2.9, z: 4 };
    const seen = (off: number, along: number, head: number, headAlong: number) => {
      const at = (x: number, y: number, a: number) => ({ x, y, z: eye.z * (1 - a) });
      const face = { x: 0, y: 1.5, z: 0 };
      const h = { ...at(head, 0, headAlong), y: eye.y + (face.y - eye.y) * headAlong };
      return enemyOpacity(at(1.37, 0, 0.75), 2.6, eye, player, false, at(off, 1.6, along), h, face);
    };
    const drawn = (opacity: number) => {
      const fade = new EnemyFade();
      for (let f = 0; f < 30; f++) fade.update(opacity, 1 / 30);
      return fade.opacity;
    };
    expect(drawn(seen(0.61, 0.87, 0.21, 0.78))).toBe(1);
    expect(drawn(seen(0.67, 0.86, 0.44, 0.77))).toBe(1);
    expect(drawn(seen(0.71, 0.91, 0.5, 0.91))).toBe(1);
    // Its head over the player's, or its back over the player's: gone.
    expect(drawn(seen(0.54, 0.87, 0.06, 0.84))).toBeLessThan(ENEMY_FLOOR + 0.05);
    expect(drawn(seen(0.27, 0.83, 0.5, 0.84))).toBeLessThan(ENEMY_FLOOR + 0.05);
  });
});
