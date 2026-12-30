import { beforeAll, describe, expect, it } from 'vitest';
import { runsIn } from '../src/combat-fx/swing-aim';
import { fightStage } from './fixtures/fight-stage';

/*
 * One who comes running into the end of the player's blow (#310). The sim hits them, but as the blow
 * was drawn they were not yet in its reach: it went through the air, and the blood came two or three
 * pictures after it. Every second hit on the walk was so.
 */
const FPS = 30;
/** By this phase the fist or the stick is on its way back or past: contact is 1, for some pictures. */
const PAST = 1.15;

/** How many hits of a walking player show, and how many of them only when the blow is past. */
async function hits(weapon: string | null, light: boolean, later: number) {
  const stage = await fightStage({
    foe: 'enemy.hollowed',
    foes: [{ ahead: 2.6, right: 0 }],
    fps: FPS,
    weapon,
    light,
    assist: true,
  });
  const presenter = stage.presenter as unknown as { damaged(e: { sourceId: unknown }): void };
  const { damaged } = presenter;
  let shows = false;
  presenter.damaged = (e) => {
    shows ||= e.sourceId === stage.me;
    damaged.call(presenter, e);
  };
  const taps = [0, 1, 2, 3, 4, 5].map((i) => Math.round((0.8 + 0.4 * i) * FPS) + later);
  let all = 0;
  let late = 0;
  for (let f = -FPS; f < 3.6 * FPS; f++) {
    // (The first press brings the enemy.)
    stage.input.touchAction('jump', f < 2 - FPS);
    stage.input.touchAction(
      'attackLight',
      taps.some((t) => f >= t && f < t + 2),
    );
    const walks = f >= 0.3 * FPS;
    stage.input.setTouchMove(walks ? 0.78 : 0, walks ? 0.62 : 0, false);
    shows = false;
    stage.step();
    if (!shows) continue;
    all++;
    const { swing } = stage.seen().find((s) => s.id === stage.me)!.view.character!;
    if (swing && swing.phase > PAST && swing.phase < 3) late++;
  }
  stage.dispose();
  return { all, late };
}

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('one who runs into a blow', () => {
  it.each([
    ['fists', null, true],
    ['fists', null, false],
    ['a stick', 'item.stick', true],
    ['a stick', 'item.stick', false],
  ] as const)('bleeds as %s gets there (%s, light %s)', async (_, weapon, light) => {
    let all = 0;
    let late = 0;
    for (let later = 0; later < 9; later++) {
      const seen = await hits(weapon, light, later);
      all += seen.all;
      late += seen.late;
    }
    expect(all).toBeGreaterThan(20);
    expect(late / all).toBeLessThan(0.15);
  });

  it('is looked for where they will be, if they come nearer', () => {
    const out = { x: 0, z: 0 };
    const me = { x: 0, z: 0 };
    expect(runsIn(me, { x: 0, z: -2 }, { x: 0, z: 4 }, out)!.z).toBeCloseTo(-1.54);
    // With the blow still winding up they come that much further.
    expect(runsIn(me, { x: 0, z: -2 }, { x: 0, z: 4 }, out, 0.1)!.z).toBeCloseTo(-1.14);
    expect(runsIn(me, { x: 0, z: -2 }, { x: 0, z: -4 }, out)).toBeNull();
    expect(runsIn(me, { x: 0, z: -2 }, { x: 0, z: 0 }, out)).toBeNull();
    expect(runsIn(me, undefined, { x: 0, z: 1 }, out)).toBeNull();
  });
});
