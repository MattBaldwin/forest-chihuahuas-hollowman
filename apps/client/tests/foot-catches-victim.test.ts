/**
 * A victim that staggers puts a foot back under the leaning trunk and stands on nearly straight knees (#310).
 * It leant back over bent knees with both feet before it: the layer that keeps feet from sliding held the
 * very foot that was to catch it. Then its feet were left behind as it ran on.
 */
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** A foot is behind the hips by this picture of the stagger, at least so far (m). */
const CAUGHT_BY = 6;
const BEHIND = 0.1;
/** The hips stay above this share of their standing height. */
const LOWEST = 0.77;
/** Running on, at most so many pictures in a row have both feet well behind the hips (m). */
const TRAILS = 0.12;
const TRAILS_FOR = 2;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe.each([
  ['bare fists', null],
  ['a stick', 'item.stick'],
] as const)('a Hollowed staggered with %s', (_name, weapon) => {
  it.each([1, 1.2, 1.5])(
    'from %s m: a foot catches it, and it runs on over its feet',
    async (ahead) => {
      const stage = await fightStage({
        foes: [{ ahead, right: 0 }],
        fps: FPS,
        weapon,
        assist: true,
        foe: 'enemy.hollowed',
        health: 1000,
      });
      const [hips, foot, away] = [new Vector3(), new Vector3(), new Vector3()];
      let stood = 0;
      let since = Number.POSITIVE_INFINITY;
      let caught = Number.NEGATIVE_INFINITY;
      let trails = 0;
      let staggers = 0;
      for (let f = -6; f < 62; f++) {
        stage.input.touchAction('jump', f < -4);
        stage.input.touchAction(
          'attackLight',
          [0, 12, 24].some((t) => f === t || f === t + 1),
        );
        stage.step();
        const it = stage.seen().find((s) => s.id !== stage.me);
        if (!it) continue;
        const me = stage.seen().find((s) => s.id === stage.me)!;
        const { root } = it.view;
        root.updateWorldMatrix(true, true);
        root.getObjectByName('Hips')!.getWorldPosition(hips);
        const height = hips.y - root.position.y;
        if (f === 0) stood = height;
        since++;
        if (it.action === 'STAGGER' && since > 20) {
          since = 0;
          // (Struck in the depth of its own blow it is low already: that is not the stagger's doing.)
          if (height < 0.93 * stood) since = Number.POSITIVE_INFINITY;
          else staggers++;
        }
        if (since > 20) continue;
        away.subVectors(root.position, me.view.root.position).setY(0).normalize();
        const at = (name: string) =>
          root.getObjectByName(name)!.getWorldPosition(foot).sub(hips).dot(away);
        const [left, right] = [at('FootL'), at('FootR')];
        if (since <= CAUGHT_BY) caught = Math.max(caught, left, right);
        if (since === CAUGHT_BY) expect(caught, 'a foot behind the hips').toBeGreaterThan(BEHIND);
        if (since <= 10)
          expect(height / stood, `the hips, picture ${since}`).toBeGreaterThan(LOWEST);
        trails = Math.min(left, right) > TRAILS ? trails + 1 : 0;
        expect(trails, `both feet behind it, picture ${since}`).toBeLessThanOrEqual(TRAILS_FOR);
      }
      stage.dispose();
      if (ahead < 1.5 || weapon) expect(staggers, 'it was staggered').toBeGreaterThan(0);
    },
  );
});
