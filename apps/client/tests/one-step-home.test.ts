import { Vector3 } from 'three';
import { beforeAll, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * After a light hit the foot that gave way steps once, to where it stands on guard (#327, #310). It came
 * all the way home and was taken out again by 17 cm at once: two layers, each with a clock of its own.
 */
const FPS = 30;
/** Struck then, and followed for so many pictures. */
const STRUCK = 60;
const FOLLOWED = 36;
/** From its furthest it goes home, and not out again by more than this (m). */
const OUT_AGAIN = 0.05;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

it.each([
  ['empty hands', null, -0.5],
  ['empty hands', null, 0.5],
  ['a stick', 'item.stick', -0.5],
  ['a stick', 'item.stick', 0.5],
])('%s: one step home (%s, struck along %s)', async (_, weapon, x) => {
  const stage = await fightStage({
    fps: FPS,
    foes: [{ ahead: 2.6, right: 0 }],
    weapon,
    health: 60,
  });
  const begins = [new Vector3(), new Vector3()];
  const far: number[][] = [[], []];
  for (let f = 0; f < STRUCK + FOLLOWED; f++) {
    const me = stage.seen().find((s) => s.id === stage.me);
    if (f === STRUCK) me!.view.character!.struck(x, 1, 0.7, 1);
    stage.step();
    const { root } = stage.seen().find((s) => s.id === stage.me)!.view;
    root.updateWorldMatrix(true, true);
    ['FootL', 'FootR'].forEach((name, i) => {
      const at = root.getObjectByName(name)!.getWorldPosition(new Vector3()).sub(root.position);
      if (f < STRUCK) begins[i]!.copy(at);
      else far[i]!.push(Math.hypot(at.x - begins[i]!.x, at.z - begins[i]!.z));
    });
  }
  stage.dispose();
  expect(Math.max(...far.flat()), 'a foot gives way (m)').toBeGreaterThan(0.15);
  for (const way of far) {
    let nearest = Infinity;
    for (const d of way.slice(way.indexOf(Math.max(...way)))) {
      nearest = Math.min(nearest, d);
      expect(d - nearest, 'out again (m)').toBeLessThan(OUT_AGAIN);
    }
  }
});
