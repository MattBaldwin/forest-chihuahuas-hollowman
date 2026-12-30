import { describe, expect, it } from 'vitest';
import {
  EnemyOpening,
  FALLEN_FLOOR,
  TEAMMATE_FLOOR,
  easeOpacity,
  playerInSight,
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
  // The camera at its usual tilt: phone sideways, upright, and in a fight, upright.
  const EYES = {
    sideways: { x: 0.5, y: 2.2, z: 3.4 },
    upright: { x: 0, y: 2.6, z: 4 },
    'upright, in a fight': { x: 0.4, y: 2.9, z: 3.8 },
  };
  it.each(Object.entries(EYES))(
    'lying there, are whole on every side of the player: %s',
    (_, from) => {
      for (const fight of [false, true])
        for (const away of [0.6, 1, 1.6])
          for (let a = 0; a < 8; a++) {
            const [x, z] = [Math.sin((a * Math.PI) / 4) * away, Math.cos((a * Math.PI) / 4) * away];
            expect(teammateOpacity({ x, y: 0, z }, from, player, fight, true), `${x} ${z}`).toBe(1);
          }
      // (Standing there, before the player, they fade as ever.)
      expect(teammateOpacity({ x: 0.1, y: 0, z: 1.6 }, from, player, true)).toBeLessThan(0.3);
    },
  );
  it('lying there, never go under what can be found and revived, wherever the camera is', () => {
    // What the downed treatment leaves of a body that can still be revived (`combat-presenter`).
    const REVIVABLE = 0.88;
    let least = 1;
    for (const y of [0.4, 1, 2.2])
      for (let x = -4; x <= 4; x += 0.25)
        for (let z = -3; z <= 5; z += 0.25)
          least = Math.min(
            least,
            teammateOpacity({ x, y: 0, z }, { ...eye, y }, player, true, true),
          );
    // Right at a lens near the ground they do give way a little.
    expect(least).toBeCloseTo(FALLEN_FLOOR, 2);
    expect(least * REVIVABLE).toBeGreaterThanOrEqual(0.7);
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
    playerInSight({ x, y: 0, z }, height, from, player, down);

  it('hide the player between the camera and them', () => {
    expect(foe(0.15, 1.4)).toBeCloseTo(0, 1);
  });
  it('hide nothing beside and beyond the player, wherever they strike from', () => {
    for (const [x, z] of [
      [1.2, 0],
      [-1.2, 0],
      [0, -1.2],
      [0.9, 0.8],
      [-0.9, 0.8],
    ] as const)
      expect(foe(x, z)).toBe(1);
  });
  it('hide the player when their back is over the player and their feet are not', () => {
    const feet = { x: 1, y: 0, z: 1.6 };
    expect(playerInSight(feet, 2.2, up, player, false)).toBe(1);
    const chest = { x: 0.25, y: 1.3, z: 1.4 };
    expect(playerInSight(feet, 2.2, up, player, false, chest)).toBeCloseTo(0, 2);
  });
  it('hide the player when their head is over the head of the player, seen from above', () => {
    // A tall one beside the player, bent towards them: feet and back are clear of the line.
    const feet = { x: 1.2, y: 0, z: 0.6 };
    const chest = { x: 1, y: 1.6, z: 0.5 };
    const face = { x: 0, y: 1.35, z: -0.3 };
    const seen = (head: { x: number; y: number; z: number }) =>
      playerInSight(feet, 2.4, up, player, false, chest, head, face);
    expect(playerInSight(feet, 2.4, up, player, false, chest)).toBe(1);
    expect(seen({ x: 0.1, y: 1.75, z: 0.45 })).toBeCloseTo(0, 1);
    // Beside it in the picture, or level with it: nothing is hidden.
    expect(seen({ x: 0.85, y: 1.75, z: 0.45 })).toBe(1);
    expect(seen({ x: 0.25, y: 1.35, z: -0.35 })).toBe(1);
  });
  it('hide nothing when they are too low to', () => {
    expect(foe(0.15, 1.4, { height: 0.7 })).toBe(1);
  });
  it('hide a player who lies there, low ones too', () => {
    expect(foe(0.1, 0.9, { down: true })).toBeLessThan(0.4);
    // One knee-high hides them from right beside them, and no longer from a step away.
    expect(foe(0.05, 0.4, { height: 0.7, down: true })).toBeLessThan(0.62);
    expect(foe(0.05, 0.4, { height: 0.7 })).toBe(1);
  });
  it('hide everything within a metre of the camera, whichever side', () => {
    const low = { x: 0, y: 1.6, z: 3 };
    expect(foe(0.9, 3.2, { eye: low })).toBeCloseTo(0, 2);
    expect(foe(1.7, 3.2, { eye: low })).toBe(1);
  });
  const run = (o: EnemyOpening, seen: number, frames: number, strikes = false) => {
    for (let f = 0; f < frames; f++) o.update(seen, 1 / 30, strikes);
    return o.share;
  };
  it('open over nine frames once they have hidden the player for a tenth of a second', () => {
    const o = new EnemyOpening();
    expect(run(o, 0, 3)).toBe(0);
    let last = 0;
    for (let f = 0; f < 9; f++) {
      const share = o.update(0, 1 / 30);
      expect(share).toBeGreaterThan(last);
      expect(share - last).toBeLessThan(0.18);
      last = share;
    }
    expect(last).toBe(1);
    // Closed again once the player has been in sight for ten.
    expect(run(o, 1, 9)).toBe(1);
    expect(run(o, 1, 11)).toBe(0);
  });
  it('stay whole when their head only crosses the head of the player', () => {
    // As measured in a fight, frame by frame at 30 a second: what is left of the player in sight.
    for (const seen of [[1, 1, 0.71, 0.4, 0.81, 0.87, 1, 1]]) {
      const o = new EnemyOpening();
      for (const share of seen) expect(o.update(share, 1 / 30)).toBe(0);
    }
  });
  it('go faint whole, at once and evenly, before one who lies on the ground', () => {
    const o = new EnemyOpening();
    let last = 1;
    for (let f = 0; f < 9; f++) {
      expect(o.update(0, 1 / 30, true, true)).toBe(0);
      expect(o.solid).toBeLessThan(last);
      expect(last - o.solid).toBeLessThan(0.13);
      last = o.solid;
    }
    expect(last).toBeCloseTo(0.3);
    // Not flipping at the edge, and solid again once the player shows, or is up.
    o.update(0.6, 1 / 30, false, true);
    expect(o.solid).toBeCloseTo(0.3);
    for (let f = 0; f < 10; f++) o.update(1, 1 / 30, false, false);
    expect(o.solid).toBe(1);
  });
  it('are never open while they wind up or strike', () => {
    const o = new EnemyOpening();
    expect(run(o, 0, 60, true)).toBe(0);
    expect(run(o, 0, 20)).toBe(1);
    // One that begins a blow closes at once, in nine frames.
    expect(run(o, 0, 9, true)).toBe(0);
  });
  it('hide the head of a player who lies there, not only over the hips', () => {
    const head = { x: 0.9, y: 0.2, z: 0.1 };
    const over = { x: 0.8, y: 0, z: 1 };
    const seen = (face?: typeof head) =>
      playerInSight(over, 2.6, up, player, true, { ...over, y: 1.6 }, { ...over, y: 2.3 }, face);
    expect(seen()).toBe(1);
    expect(seen(head)).toBeLessThan(0.15);
    // A step to the side of it, nothing is hidden.
    expect(seen({ ...head, x: -0.9 })).toBe(1);
  });
  it('do not pulse as they sway in and out of the line', () => {
    const o = new EnemyOpening();
    run(o, 0, 20);
    // Eight frames clear, two in the way, over and over; and half in the way.
    for (let f = 0; f < 90; f++) expect(o.update(f % 10 < 8 ? 1 : 0.1, 1 / 30), `${f}`).toBe(1);
    expect(run(o, 0.59, 90)).toBe(1);
  });
  it('stay whole while they stand close and hide nothing', () => {
    // As measured in a fight (a Bark Skin, 2.6 m): its back and head beside the player's, in reach.
    const eye = { x: 0, y: 2.9, z: 4 };
    const seen = (off: number, along: number, head: number, headAlong: number) => {
      const at = (x: number, y: number, a: number) => ({ x, y, z: eye.z * (1 - a) });
      const face = { x: 0, y: 1.5, z: 0 };
      const h = { ...at(head, 0, headAlong), y: eye.y + (face.y - eye.y) * headAlong };
      return playerInSight(
        at(1.37, 0, 0.75),
        2.6,
        eye,
        player,
        false,
        at(off, 1.6, along),
        h,
        face,
      );
    };
    const opened = (left: number) => run(new EnemyOpening(), left, 30);
    expect(opened(seen(0.61, 0.87, 0.21, 0.78))).toBe(0);
    expect(opened(seen(0.67, 0.86, 0.44, 0.77))).toBe(0);
    expect(opened(seen(0.71, 0.91, 0.5, 0.91))).toBe(0);
    // Its head over the player's, or its back over the player's: open.
    expect(opened(seen(0.54, 0.87, 0.06, 0.84))).toBe(1);
    expect(opened(seen(0.27, 0.83, 0.5, 0.84))).toBe(1);
  });
});
