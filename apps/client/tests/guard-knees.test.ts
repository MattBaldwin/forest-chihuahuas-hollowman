/**
 * On guard after a blow, as the phone upright shows it, no thigh lies nearly level (#310): the camera
 * looks down from behind on the right, and with the knees far bent the front foot stood on a stair.
 */
import { Vector3 } from 'three';
import { beforeAll, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { fightStage } from './fixtures/fight-stage';

/** A thigh is no further from upright than this on the screen (degrees). It was up to 57. */
const LEVEL = 47;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

it.each(['attackLight', 'attackHeavy'] as const)(
  'stands on soft knees after %s',
  async (button) => {
    const stage = await fightStage({
      foes: [{ ahead: 1.3, right: 0 }],
      weapon: null,
      fps: 30,
      health: 1000,
      assist: true,
    });
    const cam = new ThirdPersonCamera();
    cam.setAspect(780 / 1688);
    const [hip, knee] = [new Vector3(), new Vector3()];
    let seen = 0;
    for (let f = -30; f < 74; f++) {
      stage.input.touchAction(button, f >= 0 && f < (button === 'attackLight' ? 2 : 12));
      stage.step();
      const all = stage.seen();
      const { view } = all.find((s) => s.id === stage.me)!;
      const { root } = view;
      const foe = all.find((s) => s.id !== stage.me)!.view.root.position;
      view.seenFrom = cam.camera.position;
      cam.update(
        { focus: root.position, yaw: 0, pitch: 0, aiming: false, side: 1, fighting: true, foe },
        1 / 30,
      );
      // (It has come out of the blow, and is still on guard.)
      if (f < 44) continue;
      cam.camera.updateMatrixWorld(true);
      for (const side of ['L', 'R']) {
        const at = (bone: string, out: Vector3) => {
          root.getObjectByName(`${bone}${side}`)!.getWorldPosition(out).project(cam.camera);
          return out.set(out.x * 780, out.y * 1688, 0);
        };
        at('UpperLeg', hip);
        at('LowerLeg', knee);
        const off = (Math.atan2(Math.abs(knee.x - hip.x), hip.y - knee.y) * 180) / Math.PI;
        expect(off, `picture ${f}, the thigh ${side}`).toBeLessThan(LEVEL);
        seen++;
      }
    }
    stage.dispose();
    expect(seen).toBe(60);
  },
);
