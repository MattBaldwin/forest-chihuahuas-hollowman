import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Openings, OPENINGS } from '../src/scenes/look-trial/openings';

/**
 * A chair the player walks past went and came back in full view, because the camera came within two
 * metres of it (#412). What is waist-high is looked over: it only goes at the lens, or when it
 * really stands between the lens and the player's chest.
 */
const CHAIR = [0.31, 1.01, 0.42] as const;
const STEP = 1 / 30;

/** The least that is left of a thing at 0, 0 while someone runs along z past it, `aside` metres off. */
function walkPast(
  aside: number,
  height: number,
  hold: readonly [number, number, number] = CHAIR,
): number {
  const openings = new Openings();
  openings.prop({ x: 0, z: 0, yaw: 0.4, size: 1 }, 0, hold);
  const out = Array.from({ length: OPENINGS }, () => new Vector3());
  let least = 1;
  for (let t = 0; t < 3; t += STEP) {
    const who = { x: aside, y: 1.1, z: 5 - 4.5 * t };
    openings.update({ x: aside, y: height, z: who.z + 3.8 }, t, out, who);
    for (const o of out) if (o.x === 0 && o.y === 0) least = Math.min(least, o.z);
  }
  return least;
}

describe('what is waist-high, seen by the camera behind the player', () => {
  it('stays whole while they walk past it', () => {
    for (const aside of [0.8, 1, 1.3, 1.8, 2.4]) expect(walkPast(aside, 2.3), `${aside}`).toBe(1);
  });

  it('goes when it hides whoever crouches or lies right behind it, from either camera', () => {
    // A phone upright, one held sideways, and one that looks up.
    for (const [height, back] of [
      [3.16, 4.66],
      [1.6, 3.4],
      [1.3, 3.3],
    ] as const)
      for (const lower of [0.5, 0.8]) {
        const out = Array.from({ length: OPENINGS }, () => new Vector3());
        for (const things of [new Openings()]) {
          things.prop({ x: 0, z: 0, yaw: 0, size: 1.12 }, 0, CHAIR);
          things.lower = lower;
          // As near to it as their body lets them stand.
          const who = { x: 0, y: 1.1, z: -0.85 };
          for (let t = 0; t < 1; t += STEP)
            things.update({ x: 0, y: height, z: who.z + back }, t, out, who);
          const left = out.find((o) => o.x === 0 && o.y === 0)?.z ?? 1;
          expect(left, `${height} ${lower} ${things.constructor.name}`).toBe(0);
        }
      }
  });

  it('goes where the lens would be in it', () => {
    expect(walkPast(0.5, 1.2)).toBe(0);
  });

  it('holds for a slim post or sign as well, however tall', () => {
    const sign = [0.6, 1.62, 0.12] as const;
    for (const aside of [1.3, 1.8, 2.4]) expect(walkPast(aside, 2.3, sign), `${aside}`).toBe(1);
    // Before the player it still goes.
    expect(walkPast(0, 2.3, sign)).toBe(0);
  });

  it('is no rule for what is tall and broad: that goes beside them', () => {
    expect(walkPast(1.1, 2.3, [0.8, 2.2, 0.42])).toBe(0);
  });
});
