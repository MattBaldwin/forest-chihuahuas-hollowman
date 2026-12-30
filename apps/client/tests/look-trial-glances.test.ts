import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { APART, GLANCES, Glances } from '../src/scenes/look-trial/glances';

const list = () => Array.from({ length: GLANCES }, () => new Vector3());
const WHO = new Vector3(0, 1, 0);

/** Moves the camera along x at 3 m/s, `rate` pictures a second, and gives where it was. */
function run(rate: number, seconds: number, hold = 0) {
  const g = new Glances();
  const [eyes, whos] = [list(), list()];
  for (let i = 0; i <= Math.round((seconds + hold) * rate); i++) {
    const t = i / rate;
    g.update(t, new Vector3(3 * Math.min(t, seconds), 0, 0), WHO, true, eyes, whos);
  }
  return eyes.map((e) => e.x);
}

describe('look trial: where the camera was a moment ago (#412)', () => {
  it('goes back in even steps of time, however many pictures a second there are', () => {
    for (const rate of [24, 30, 60, 144])
      run(rate, 1).forEach((x, k) => expect(x).toBeCloseTo(3 - 3 * k * APART, 4));
  });
  it('settles where the camera stands', () => {
    for (const x of run(60, 1, GLANCES * APART)) expect(x).toBeCloseTo(3, 5);
  });
  it('starts afresh when the view jumps or someone else is followed', () => {
    const g = new Glances();
    const [eyes, whos] = [list(), list()];
    g.update(0, new Vector3(0, 0, 0), WHO, true, eyes, whos);
    g.update(0.03, new Vector3(0.1, 0, 0), WHO, true, eyes, whos);
    g.update(0.06, new Vector3(9, 0, 0), WHO, true, eyes, whos);
    for (const e of eyes) expect(e.x).toBe(9);
    const below = new Vector3(9, -1e6, 0);
    g.update(0.09, new Vector3(9.1, 0, 0), below, false, eyes, whos);
    for (const w of whos) expect(w.y).toBe(-1e6);
    for (const e of eyes) expect(e.x).toBeCloseTo(9.1, 6);
  });
});
