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

/*
 * As it was seen on film: after three seconds of blows both ways, by the figures of the game. They had leaned
 * off the one who struck them, and fell from there with that lean once more on top: 20 cm off the fist at once.
 */
it.each([
  [1.3, 3],
  [1.3, 3.1],
  [1.6, 3],
  [1.6, 3.07],
])(
  'their body leaves the fist after it, not with it (from %s m, pressed from %s s on)',
  async (ahead, later) => {
    const stage = await fightStage({
      fps: FPS,
      foes: [{ ahead, right: 0 }],
      foe: 'enemy.hollowed',
      weapon: null,
      assist: true,
      trial: true,
    });
    const presses = [0.3, 0.62, 0.95, 1.6, 2, 2.4, 3.2, 3.6, 4, 4.8, 5.2, 5.6].map((t) =>
      Math.round((t + later) * FPS),
    );
    let felled = false;
    const fist = new Vector3();
    const head = new Vector3();
    const was = new Vector3();
    while (!felled && stage.t < 10) {
      const picture = Math.round(stage.t * FPS);
      // (Enemies act only once the player has pressed something.)
      if (picture === 0) stage.input.touchAction('jump', true);
      if (picture === 2) stage.input.touchAction('jump', false);
      if (presses.includes(picture)) stage.input.touchAction('attackLight', true);
      if (presses.includes(picture - 2)) stage.input.touchAction('attackLight', false);
      stage.step();
      const seen = stage.seen();
      const foe = seen.find((s) => s.id !== stage.me);
      if (!foe) continue;
      foe.view.character!.fallsClear(); // as `PlayerView` has every enemy of the game
      foe.view.root.updateWorldMatrix(true, true);
      was.copy(head);
      foe.view.character!.headAt(head);
      if (foe.action !== 'DEFEATED') continue;
      felled = true;
      seen.find((s) => s.id === stage.me)!.view.character!.weaponAt(1, fist);
      expect(fromSkin(fist, foe.view.character!.body), 'metres from fist to skin').toBeLessThan(
        0.09,
      );
      expect(head.distanceTo(was), 'the head, in that picture (m)').toBeLessThan(0.08);
    }
    stage.dispose();
    expect(felled).toBe(true);
  },
);
