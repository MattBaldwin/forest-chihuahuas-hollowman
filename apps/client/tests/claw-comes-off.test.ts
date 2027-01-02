import { Vector3 } from 'three';
import { beforeAll, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * What a viewer saw in the fight films (#440): an enemy that had just struck went from bent double to
 * upright with an arm up in ONE picture, right before the stick reached it, and it read as a reaction
 * before the blow. It tears its hand loose, and stands up, over several.
 */
const FPS = 30;
/** Once it has struck, its hand goes no further than this in a picture, seen from its hips (m). It was 0.49. */
const HAND = 0.24;
/** ... and hand and head together (m). It was 0.59. */
const BOTH = 0.32;
/** Loose of whom it struck (phase). */
const LOOSE = 1.01;
/** The moments of the light button (s), from fights that showed it. */
const PRESSES = [
  [0.39, 0.71, 2.01, 2.81, 3.61, 4.01, 4.33, 4.65, 4.97, 5.77],
  [0.38, 1.18, 1.58, 2.88, 4.18, 4.98, 5.38, 5.78],
  [0.64, 1.64, 2.94, 3.26, 3.66, 4.66, 5.06, 5.86],
  [0.34, 0.74, 1.74, 2.14, 2.54, 2.94, 4.24, 5.04],
  [0.46, 1.26, 1.66, 1.98, 2.38, 2.78, 3.1, 4.1, 4.5, 4.82],
  [0.33, 0.73, 2.03, 2.43, 3.23, 4.03, 4.35, 5.35],
];

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

it.each([
  // (Struck they let go of their own blow: it takes more fights to see as many.)
  ['a stick', 'item.stick', PRESSES.slice(0, 5)],
  ['bare fists', null, PRESSES.slice(3)],
])('an enemy takes its hand off the player in its own time, against %s', async (_, weapon, all) => {
  const [hand, head, hips] = [new Vector3(), new Vector3(), new Vector3()];
  let seen = 0;
  for (const taps of all) {
    const stage = await fightStage({
      foe: 'enemy.hollowed',
      foes: [
        { ahead: 1.6, right: 0 },
        { ahead: 1.8, right: 1.2 },
      ],
      weapon,
      fps: FPS,
      assist: true,
      health: 90,
    });
    const was = new Map<number, { hand: Vector3; head: Vector3 }>();
    while (stage.t < 6.6) {
      const f = Math.round(stage.t * FPS);
      for (const t of taps) {
        const a = Math.round(t * FPS);
        if (f === a) stage.input.touchAction('attackLight', true);
        if (f === a + 2) stage.input.touchAction('attackLight', false);
      }
      stage.step();
      for (const { id, kind, view, action } of stage.seen()) {
        if (kind !== 'ENEMY') continue;
        const { root, swing } = view.character!;
        root.updateWorldMatrix(true, true);
        view.character!.hipsAt(hips);
        view.character!.headAt(head);
        head.sub(hips);
        hand.setFromMatrixPosition(root.getObjectByName('HandR')!.matrixWorld).sub(hips);
        const last = was.get(id);
        was.set(id, { hand: hand.clone(), head: head.clone() });
        // (Struck or put down it goes as the blow sends it.)
        if (!last || !swing || swing.phase <= LOOSE || !/ATTACK/.test(action)) continue;
        const goes = hand.distanceTo(last.hand);
        const at = `${id} in ${f}, phase ${swing.phase.toFixed(2)}`;
        expect.soft(goes, `hand of ${at}`).toBeLessThan(HAND);
        expect.soft(goes + head.distanceTo(last.head), `${at}`).toBeLessThan(BOTH);
        seen++;
      }
    }
    stage.dispose();
  }
  expect(seen).toBeGreaterThan(60);
});
