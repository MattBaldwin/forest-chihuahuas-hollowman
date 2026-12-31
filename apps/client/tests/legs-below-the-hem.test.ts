/**
 * Seen from the game's own camera, behind and above, one on guard has two legs (#310). A thigh that points
 * away from the camera is drawn as nothing: with a stick they stood on one leg, the other foot on a box, and
 * with bare fists the knee came up like that after every blow. Measured on the picture, not on the body: how
 * far each knee is below the hem of the shirt, as a share of the leg's drawn length. One who just stands there
 * comes to 0.30 to 0.35 from this camera; the stick's guard came to 0.13, and read as one leg.
 *
 * With the stick the lunge itself read as that foot on a box for as long as they stayed in it: half a second
 * after every blow, and in a chain for all of it. It is left while the stick still goes through.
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
const HOME_FROM = { fists: 0.45, stick: 0.6 } as const;
/** ... and from here on no knee is drawn above the hem any more: 0.3 s after it lands. */
const NOT_ABOVE_FROM = { fists: 0.45, stick: 0.5 } as const;
/** The hips over the ground (m) in the first two lunges, and between the blows. They were 0.62 and 0.72. */
const LUNGES_AT = 0.68;
const STANDS_BETWEEN = 0.76;
/** So long on end a knee may be above the hem in a blow of a chain (s): two pictures of a film; held, it reads. */
const HELD = 0.1;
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
          if (t < NOT_ABOVE_FROM[kind]) continue;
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
              t < HOME_FROM[kind] ? 0 : t < ON_GUARD_FROM ? WAY_HOME : GUARD,
            );
          }
        }
      } finally {
        stage.dispose();
      }
      expect(bones).toHaveLength(2);
    },
  );

  it('through a whole chain with the stick no knee stays above the hem once a blow has landed', async () => {
    const stage = await fightStage({
      foes: [{ ahead: 1.3, right: 0 }],
      weapon: 'item.stick',
      fps,
      health: 1000,
    });
    const camera = new ThirdPersonCamera();
    camera.setAspect(WIDTH / HEIGHT);
    const at = [new Vector3(), new Vector3(), new Vector3()] as const;
    let above = 0;
    let longest = 0;
    const landed = new Set<string>();
    try {
      for (let f = -fps; f < 1.5 * fps; f++) {
        const t = f / fps;
        const taps = [0, 1 / 3, 2 / 3];
        stage.input.touchAction(
          'attackLight',
          taps.some((p) => t >= p && t < p + 0.1),
        );
        stage.step();
        const seen = stage.seen();
        const { view } = seen.find(({ id }) => id === stage.me)!;
        const foe = seen.find(({ id }) => id !== stage.me)!.view.root.position;
        view.seenFrom = camera.camera.position;
        const focus = view.root.position;
        camera.update(
          { focus, yaw: 0, pitch: 0, aiming: false, side: 1, fighting: true, foe },
          1 / fps,
        );
        camera.camera.updateMatrixWorld(true);
        const swing = view.character!.swing;
        if (!swing || swing.phase < 1) continue;
        const { motion } = swing;
        landed.add(motion);
        const shares = ['L', 'R'].map((side) => {
          const [hem, knee, foot] = at;
          const { x, z } = camera.camera.position;
          ['UpperLeg', 'LowerLeg', 'Foot'].forEach((b, i) =>
            view.root.getObjectByName(b + side)!.getWorldPosition(at[i]!),
          );
          const far = Math.hypot(x - hem.x, z - hem.z);
          hem.x += ((x - hem.x) / far) * OUT;
          hem.z += ((z - hem.z) / far) * OUT;
          hem.y += HEM;
          for (const p of at) p.project(camera.camera).multiply(new Vector3(WIDTH, HEIGHT, 0));
          return (hem.y - knee.y) / Math.hypot(hem.x - foot.x, hem.y - foot.y);
        });
        above = Math.min(...shares) < 0 ? above + 1 / fps : 0;
        longest = Math.max(longest, above);
      }
    } finally {
      stage.dispose();
    }
    // (At 10 a second one of them is over between two pictures.)
    expect(landed.size).toBeGreaterThanOrEqual(fps > 10 ? 3 : 2);
    expect(longest, 'a knee above the hem, on end (s)').toBeLessThan(HELD);
  });

  it('between two blows with the stick they come up out of the lunge', async () => {
    const stage = await fightStage({
      foes: [{ ahead: 1.3, right: 0 }],
      weapon: 'item.stick',
      fps,
      health: 1000,
    });
    const at = new Vector3();
    const hips: number[] = [];
    try {
      for (let f = -fps; f < 1.2 * fps; f++) {
        const t = f / fps;
        stage.input.touchAction(
          'attackLight',
          [0, 1 / 3, 2 / 3].some((p) => t >= p && t < p + 0.1),
        );
        stage.step();
        const { view } = stage.seen().find(({ id }) => id === stage.me)!;
        view.root.getObjectByName('Hips')!.getWorldPosition(at);
        hips.push(at.y - view.root.position.y);
      }
    } finally {
      stage.dispose();
    }
    const between = (from: number, to: number) => hips.slice((1 + from) * fps, (1 + to) * fps + 1);
    // The three land 0.2 s after they are pressed at the soonest, the last one after 0.3 s.
    const lunges = [between(0.2, 0.34), between(0.5, 0.7), between(0.95, 1.15)].map((l) =>
      Math.min(...l),
    );
    const ups = [between(0.3, 0.6), between(0.65, 1)].map((l) => Math.max(...l));
    ups.forEach((up, i) => {
      expect(lunges[i]!, `the hips in blow ${i + 1} (m)`).toBeGreaterThan(LUNGES_AT);
      expect(up, `the hips after blow ${i + 1} (m)`).toBeGreaterThan(STANDS_BETWEEN);
      expect(up - lunges[i + 1]!, `down into blow ${i + 2} (m)`).toBeGreaterThan(0.04);
    });
  });
});
