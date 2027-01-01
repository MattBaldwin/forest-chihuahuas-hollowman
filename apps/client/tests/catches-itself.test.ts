/**
 * Struck out of a blow of their own by one that staggers, the player puts a foot back and stands on it
 * (#310). They sat down in the air: the hips went back and down by two hands' breadths while both feet
 * stayed before them, and the one that was to catch them came down where it would have without the blow.
 */
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** When the foot has to be there, in pictures from the blow on. */
const CAUGHT = [6, 9] as const;
/** The hips are never lower than this (m; standing: 0.83). */
const LOWEST = 0.54;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('a player staggered', () => {
  it.each([0.4, 1, 1.4, 1.7, 2, 2.3])(
    'who strikes from %s s on: a foot catches them',
    async (first) => {
      const stage = await fightStage({
        foes: [
          { ahead: 1.6, right: 0 },
          { ahead: 1.8, right: 1.2 },
        ],
        fps: FPS,
        weapon: null,
        assist: true,
        foe: 'enemy.hollowed',
        health: 600,
      });
      const [hips, foot, was, away] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
      let since = Number.POSITIVE_INFINITY;
      let seen = 0;
      for (let f = -6; f < 5 * FPS; f++) {
        const t = f / FPS;
        stage.input.touchAction('jump', f === -6 || f === -5);
        stage.input.touchAction('attackLight', t >= first && (t - first) % 1.2 < 0.07);
        stage.step();
        const me = stage.seen().find((s) => s.id === stage.me)!;
        me.view.root.updateWorldMatrix(true, true);
        const at = (name: string, out: Vector3) =>
          me.view.root.getObjectByName(name)!.getWorldPosition(out);
        at('Hips', hips);
        since++;
        if (me.action === 'STAGGER' && !(since < 2 * FPS)) since = 0;
        if (since === 0) was.copy(hips);
        if (since > CAUGHT[1]) continue;
        expect(hips.y, `the hips, ${since} pictures on`).toBeGreaterThan(LOWEST);
        if (since < CAUGHT[0]) continue;
        // The way the blow sends them.
        away.subVectors(hips, was).setY(0).normalize();
        const behind = Math.max(
          ...['FootL', 'FootR'].map((n) => at(n, foot).sub(hips).setY(0).dot(away)),
        );
        expect(behind, `a foot behind the hips, ${since} pictures on`).toBeGreaterThan(0.02);
        seen++;
      }
      stage.dispose();
      expect(seen, 'they were staggered').toBeGreaterThan(0);
    },
  );
});
