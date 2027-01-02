import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';
import { fromSkin } from './fixtures/skin-depth';

/*
 * The punch that fells somebody is on them in the picture it does (#310). With the word that they
 * fell they were nobody's target any more: the fist went on straight ahead and stopped 17 to 31 cm
 * from their skin, and the puff hung in between.
 */
const FPS = 30;
const TAPS = [0.4, 0.72, 1.04, 2.2, 2.52, 2.84, 3.6, 3.95, 4.3, 5, 5.35, 5.7];

it.each([0, 0.05, 0.2, 0.33, 0.47])('pressed %s s later', async (later) => {
  const stage = await fightStage({
    fps: FPS,
    foes: [{ ahead: 1.3, right: 0 }],
    foe: 'enemy.hollowed',
    weapon: null,
    assist: true,
  });
  const presses = TAPS.map((t) => Math.round((t + later) * FPS));
  let felled = false;
  const fist = new Vector3();
  while (!felled && stage.t < 7) {
    const picture = Math.round(stage.t * FPS);
    if (presses.includes(picture)) stage.input.touchAction('attackLight', true);
    if (presses.includes(picture - 2)) stage.input.touchAction('attackLight', false);
    stage.step();
    const seen = stage.seen();
    const foe = seen.find((s) => s.id !== stage.me);
    if (foe?.action !== 'DEFEATED') continue;
    felled = true;
    foe.view.root.updateWorldMatrix(true, true);
    seen.find((s) => s.id === stage.me)!.view.character!.weaponAt(1, fist);
    expect(fromSkin(fist, foe.view.character!.body), 'metres from fist to skin').toBeLessThan(0.1);
  }
  stage.dispose();
  expect(felled).toBe(true);
});
