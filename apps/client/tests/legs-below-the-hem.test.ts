/**
 * Seen from the game's own camera, behind and above, one on guard has two legs (#310). A thigh that points
 * away from the camera is drawn as nothing: with a stick they stood on one leg, the other foot on a box, and
 * with bare fists the knee came up like that after every blow. Measured on the picture, not on the body: how
 * far each knee is below the hem of the shirt, as a share of the leg's drawn length. One who just stands there
 * comes to 0.30 to 0.35 from this camera; the stick's guard came to 0.13, and read as one leg.
 */
import { type Object3D, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { fightStage } from './fixtures/fight-stage';

const [WIDTH, HEIGHT] = [780, 1688];
/** The hem hangs so far below the hip joint, and stands so far out from it towards the camera (m). */
const HEM = -0.03;
const OUT = 0.12;
const GUARD = 0.23;
const WAY_HOME = 0.17;
/** Until so long after the press the blow itself has the body (s): a lunge is not measured here. */
const HOME_FROM = { fists: 0.45, stick: 0.72 } as const;
const ON_GUARD_FROM = 0.8;
const UNTIL = 2.4;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe.each([60, 30, 20, 10])('at %d pictures a second', (fps) => {
  it.each([
    ['fists', null, 0.85],
    ['fists', null, 1.3],
    ['stick', 'item.stick', 0.85],
    ['stick', 'item.stick', 1.3],
  ] as const)(
    '%s, home from a blow and on guard, both legs show (%s, %d m)',
    async (kind, weapon, ahead) => {
      const stage = await fightStage({ foes: [{ ahead, right: 0 }], weapon, fps, health: 1000 });
      const camera = new ThirdPersonCamera();
      camera.setAspect(WIDTH / HEIGHT);
      const [hem, knee, foot] = [new Vector3(), new Vector3(), new Vector3()];
      const bones: Object3D[][] = [];
      const onScreen = (bone: Object3D, out: Vector3, up = 0, near = 0) => {
        bone.getWorldPosition(out);
        const { x, z } = camera.camera.position;
        const far = Math.hypot(x - out.x, z - out.z);
        out.x += ((x - out.x) / far) * near;
        out.z += ((z - out.z) / far) * near;
        out.y += up;
        out.project(camera.camera);
        return out.set(out.x * WIDTH, out.y * HEIGHT, 0);
      };
      try {
        for (let f = -fps; f < UNTIL * fps; f++) {
          const t = f / fps;
          stage.input.touchAction('attackLight', t >= 0 && t < 0.1);
          stage.step();
          const seen = stage.seen();
          const { view } = seen.find(({ id }) => id === stage.me)!;
          const foe = seen.find(({ id }) => id !== stage.me)!;
          view.seenFrom = camera.camera.position;
          camera.update(
            {
              focus: view.root.position,
              yaw: 0,
              pitch: 0,
              aiming: false,
              side: 1,
              fighting: true,
              foe: foe.view.root.position,
            },
            1 / fps,
          );
          if (t < HOME_FROM[kind]) continue;
          camera.camera.updateMatrixWorld(true);
          if (bones.length === 0)
            for (const side of ['L', 'R'])
              bones.push(
                ['UpperLeg', 'LowerLeg', 'Foot'].map((b) => view.root.getObjectByName(b + side)!),
              );
          for (const [i, leg] of bones.entries()) {
            onScreen(leg[0]!, hem, HEM, OUT);
            onScreen(leg[1]!, knee);
            onScreen(leg[2]!, foot);
            const share = (hem.y - knee.y) / Math.hypot(hem.x - foot.x, hem.y - foot.y);
            expect(share, `${t.toFixed(2)} s, ${'LR'[i]}: knee below the hem`).toBeGreaterThan(
              t < ON_GUARD_FROM ? WAY_HOME : GUARD,
            );
          }
        }
      } finally {
        stage.dispose();
      }
      expect(bones).toHaveLength(2);
    },
  );
});
