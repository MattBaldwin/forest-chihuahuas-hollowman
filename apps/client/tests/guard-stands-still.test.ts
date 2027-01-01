import type { Object3D } from 'three';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/** This long after the last blow both boots are where the guard has them (s). */
const SETTLED = 1;
/** ... and for so long it stays on guard (s). */
const UNTIL = 1.9;
/** From there on neither boot goes further than this from where it stands (m): it breathes. */
const STAYS = 0.03;

const now = new Vector3();

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('on guard after a blow, standing', () => {
  describe.each([60, 30, 20] as const)('at %d pictures a second', (fps) => {
    it.each([
      ['fists', null, 1],
      ['fists', null, 3],
      ['a stick', 'item.stick', 1],
      ['a stick', 'item.stick', 3],
    ] as const)('with %s, both boots stay where they are (%s, blows: %d)', async (_, weapon, n) => {
      const stage = await fightStage({ foes: [{ ahead: 1.05, right: 0 }], weapon, fps });
      const taps = [0, 0.4, 0.8].slice(0, n);
      const last = taps.at(-1)! + 0.2;
      const boots: Object3D[] = [];
      const stood = [new Vector3(), new Vector3()];
      let furthest = 0;
      try {
        for (let f = 0; f < (last + UNTIL) * fps; f++) {
          const t = f / fps;
          stage.input.touchAction(
            'attackLight',
            taps.some((at) => t >= at && t < at + 0.1),
          );
          stage.step();
          if (t < last + SETTLED) continue;
          const { root } = stage.seen().find(({ id }) => id === stage.me)!.view;
          if (boots.length === 0) {
            boots.push(root.getObjectByName('FootL')!, root.getObjectByName('FootR')!);
            boots.forEach((boot, i) => boot.getWorldPosition(stood[i]!));
          }
          boots.forEach((boot, i) => {
            furthest = Math.max(furthest, boot.getWorldPosition(now).distanceTo(stood[i]!));
          });
        }
      } finally {
        stage.dispose();
      }
      expect(boots).toHaveLength(2);
      expect(furthest).toBeLessThan(STAYS);
    });
  });
});
