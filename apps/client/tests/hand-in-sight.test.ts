/**
 * After a blow from above the hand stays in the picture (#440). Seen in film, with a stone: it went on
 * across the belly, and for eight pictures there was a back and no arm. The camera stands behind whoever
 * fights: a hand that is no further out than the trunk is wide is hidden by it.
 */
import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** Half the width of a trunk, in its shirt (m). */
const TRUNK = 0.19;
/** So many pictures on end at most. */
const HIDDEN = 2;
/** From the blow until the hand is home (pictures). */
const LOOKED_AT = 14;

it.each([
  ['slam', 'attackLight'],
  ['overhand', 'attackHeavy'],
] as const)('%s: the hand is not lost behind the back', async (motion, button) => {
  const stage = await fightStage({
    fps: FPS,
    foes: [{ ahead: 1.3, right: 0 }],
    weapon: 'item.rock',
    health: 900,
    assist: true,
  });
  const press = Math.round(0.4 * FPS);
  let since = -1;
  let hidden = 0;
  let most = 0;
  while (stage.t < 4 && since < LOOKED_AT) {
    const f = Math.round(stage.t * FPS);
    if (f === press) stage.input.touchAction(button, true);
    if (f === press + 2) stage.input.touchAction(button, false);
    stage.step();
    const { root, character } = stage.seen().find((s) => s.id === stage.me)!.view;
    if (since < 0 && !(character!.swing?.motion === motion && character!.swing.phase >= 1))
      continue;
    since++;
    root.updateWorldMatrix(true, true);
    const at = (n: string) =>
      root.worldToLocal(root.getObjectByName(n)!.getWorldPosition(new Vector3()));
    const out = Math.abs(at('HandR').x - (at('Chest').x + at('Hips').x) / 2);
    hidden = out < TRUNK ? hidden + 1 : 0;
    most = Math.max(most, hidden);
  }
  stage.dispose();
  expect(since).toBe(LOOKED_AT);
  expect(most, 'pictures on end behind the back').toBeLessThanOrEqual(HIDDEN);
});
