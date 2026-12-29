import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * A blow on the walk (#310): back, up through them at the height of the chest, a stop there, and on in
 * one sweep. It stopped with the stick hanging at the thigh, and a second time on the way up when the
 * other one struck in the same moment.
 */
const FPS = 30;
/** Where the end of the stick is as it lands (m): the chest of one who stands, not the thigh. */
const LOWEST = 1.15;
const HIGHEST = 1.75;
/** The stop is this many pictures at least, and at most. */
const STOPS = [2, 5];
/** Once it goes on, it does not stop again on the way through: at least this per picture (m). */
const GOES_ON = 0.08;

interface Picture {
  phase: number;
  tip: Vector3;
  moved: number;
}

/** Walks ahead into them and strikes; the taps are the owner's films'. */
async function walk(foe: { ahead: number; right: number }, taps: number[], from: number) {
  const stage = await fightStage({ foes: [foe], foe: 'enemy.hollowed', fps: FPS, assist: true });
  const out: Picture[] = [];
  const last = new Vector3();
  const [first, until] = [taps.at(-1)!, taps.at(-1)! + 0.8];
  for (let f = 0; f < until * FPS; f++) {
    for (const t of taps) {
      if (Math.round(t * FPS) === f) stage.input.touchAction('attackLight', true);
      if (Math.round((t + 0.07) * FPS) === f) stage.input.touchAction('attackLight', false);
    }
    stage.input.setTouchMove(0, f / FPS >= from ? 1 : 0, false);
    stage.step();
    const { root, character } = stage.seen().find((s) => s.id === stage.me)!.view;
    const tip = new Vector3();
    character!.weaponAt(1, tip);
    root.worldToLocal(tip);
    if (f / FPS >= first)
      out.push({ phase: character!.swing?.phase ?? 9, tip, moved: tip.distanceTo(last) });
    last.copy(tip);
  }
  stage.dispose();
  return out;
}

describe.each([
  ['round them, as in the film', { ahead: 2, right: 0 }, [0.8, 1.2, 1.6, 2.9, 3.9, 5.2], 4.7],
  ['straight at them', { ahead: 2.6, right: 0 }, [0.9], 0.2],
  ['from their left', { ahead: 1.7, right: 1 }, [0.6], 0.2],
  ['from their right', { ahead: 1.7, right: -1 }, [0.6], 0.2],
] as const)('a blow on the walk, %s', (_, foe, taps, from) => {
  let seen: Picture[] = [];
  beforeAll(async () => {
    seen = await walk(foe, [...taps], from);
  });

  it('lands at the height of the chest and stops there', () => {
    const stands = seen.filter((p) => p.phase === 1);
    expect(stands.length).toBeGreaterThanOrEqual(STOPS[0]!);
    expect(stands.length).toBeLessThanOrEqual(STOPS[1]!);
    expect(stands[0]!.tip.y).toBeGreaterThan(LOWEST);
    expect(stands[0]!.tip.y).toBeLessThan(HIGHEST);
  });

  it('goes on in one sweep', () => {
    const goes = seen.filter((p) => p.phase > 1 && p.phase < 2.1);
    expect(goes.length).toBeGreaterThan(1);
    for (const p of goes) expect(p.moved).toBeGreaterThan(GOES_ON);
  });
});
