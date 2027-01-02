import { type Object3D, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * One who stood low as the last punch landed, but upright, fell as if bent double (#440): to lie off whoever
 * struck them that fall had them whirl half round, by 170 degrees in a third of a second. They go over backwards.
 */
const FPS = 30;
/** From the picture they are struck down in (degrees): the hips, all in all, and in one picture. */
const TURNS = 60;
const IN_A_PICTURE = 14;
/** ... and the head comes up no further than this before it goes down (m). */
const UP_FIRST = 0.1;
const PICTURES = 24;

const place = (root: Object3D, bone: string) =>
  root.getObjectByName(bone)!.getWorldPosition(new Vector3());

it.each([
  [1.6, [0.4, 0.72, 1.04, 2.2, 2.52, 2.84, 3.6, 3.95, 4.3, 5, 5.35, 5.7]],
  [1.3, [0.3, 0.62, 0.95, 1.6, 2, 2.4, 3.2, 3.6, 4, 4.8, 5.2, 5.6]],
])('punched down from %s m', async (ahead, taps) => {
  const stage = await fightStage({
    fps: FPS,
    foes: [{ ahead, right: 0 }],
    foe: 'enemy.hollowed',
    weapon: null,
    assist: true,
  });
  const presses = taps.map((t) => Math.round(t * FPS));
  const turned: number[] = [];
  const heads: number[] = [];
  let was = 0;
  while (stage.t < 8 && turned.length <= PICTURES) {
    const picture = Math.round(stage.t * FPS);
    if (turned.length === 0 && presses.includes(picture))
      stage.input.touchAction('attackLight', true);
    if (presses.includes(picture - 2)) stage.input.touchAction('attackLight', false);
    stage.step();
    const foe = stage.seen().find((s) => s.id !== stage.me);
    if (!foe) continue;
    foe.view.character!.fallsClear(); // as `PlayerView` has every enemy of the game
    const { root } = foe.view;
    root.updateWorldMatrix(true, true);
    const across = place(root, 'UpperLegL').sub(place(root, 'UpperLegR'));
    const yaw = (Math.atan2(across.z, across.x) * 180) / Math.PI;
    if (foe.action === 'DEFEATED') {
      turned.push(turned.length === 0 ? 0 : ((yaw - was + 540) % 360) - 180);
      heads.push(place(root, 'Head').y);
    }
    was = yaw;
  }
  stage.dispose();
  expect(turned.length).toBe(PICTURES + 1);
  let all = 0;
  turned.forEach((by, i) => {
    all += by;
    expect.soft(Math.abs(by), `turned in picture ${i}`).toBeLessThan(IN_A_PICTURE);
    expect.soft(Math.abs(all), `turned by picture ${i}`).toBeLessThan(TURNS);
  });
  expect(Math.max(...heads) - heads[0]!).toBeLessThan(UP_FIRST);
});
