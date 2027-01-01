/**
 * From one blow of a chain to the next the chest goes back the short way (#440). Seen in film, struck to
 * the right of the picture: after the second blow he turned on until his chest faced the camera, and all
 * the way back for the third, in six pictures. The arm takes the stick round that far, not the whole body.
 */
import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** How far the chest turns away to the right between two blows (degrees). */
const TURNS = 45;

it('a chain of three with the stick: the chest turns no further than it has to', async () => {
  const stage = await fightStage({
    fps: FPS,
    foes: [{ ahead: 1.4, right: 0 }],
    weapon: 'item.stick',
    health: 300,
    assist: true,
  });
  const presses = [0.4, 0.72, 1.05].map((t) => Math.round(t * FPS));
  let most = 0;
  const blows = new Set<string>();
  while (stage.t < 2.4) {
    const f = Math.round(stage.t * FPS);
    if (presses.includes(f)) stage.input.touchAction('attackLight', true);
    if (presses.includes(f - 2)) stage.input.touchAction('attackLight', false);
    stage.step();
    const { root, character } = stage.seen().find((s) => s.id === stage.me)!.view;
    const motion = character!.swing?.motion;
    if (motion) blows.add(motion);
    if (motion !== 'backhand' && motion !== 'overhead') continue;
    root.updateWorldMatrix(true, true);
    const at = (n: string) => root.getObjectByName(n)!.getWorldPosition(new Vector3());
    const across = at('UpperArmR').sub(at('UpperArmL'));
    const chest = (Math.atan2(across.z, across.x) * -180) / Math.PI;
    const turned = chest - (root.rotation.y * 180) / Math.PI;
    most = Math.max(most, -(((((turned + 180) % 360) + 360) % 360) - 180));
  }
  stage.dispose();
  expect([...blows]).toEqual(['forehand', 'backhand', 'overhead']);
  expect(most, 'degrees to the right').toBeLessThan(TURNS);
  expect(most, 'it still draws back').toBeGreaterThan(25);
});
