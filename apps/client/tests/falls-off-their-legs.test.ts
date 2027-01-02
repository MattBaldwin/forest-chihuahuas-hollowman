import { type Object3D, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * Struck down with a bare fist at arm's length, they fall clear of the legs of whoever did it (#310). One
 * bent double went over with a leg against theirs: seen from behind, its foot was on the far side.
 */
const FPS = 30;
const TAPS = [0.4, 0.72, 1.04, 2.2, 2.52, 2.84, 3.6, 3.95, 4.3, 5, 5.35, 5.7];
/** From the bones of one leg to those of another (m): two trouser legs side by side are 0.16. */
const APART = 0.2;
const PICTURES = 30;

const place = (root: Object3D, bone: string) =>
  root.getObjectByName(bone)!.getWorldPosition(new Vector3());

/** Thigh and shin of both legs, as points a few centimetres apart. */
function legs(root: Object3D): Vector3[] {
  return ['L', 'R'].flatMap((side) => {
    const [hip, knee, ankle] = ['UpperLeg', 'LowerLeg', 'Foot'].map((b) => place(root, b + side));
    return Array.from({ length: 12 }, (_, i) => [
      hip!.clone().lerp(knee!, i / 12),
      knee!.clone().lerp(ankle!, (i + 1) / 12),
    ]).flat();
  });
}

it.each([
  [1.3, 0.05],
  [1.6, 0],
  [1.6, 0.47],
])('at somebody %s m off, pressed %s s later', async (ahead, later) => {
  const stage = await fightStage({
    fps: FPS,
    foes: [{ ahead, right: 0 }],
    foe: 'enemy.hollowed',
    weapon: null,
    assist: true,
  });
  const presses = TAPS.map((t) => Math.round((t + later) * FPS));
  let falls = -1;
  while (stage.t < 8 && falls < PICTURES) {
    const picture = Math.round(stage.t * FPS);
    if (falls < 0 && presses.includes(picture)) stage.input.touchAction('attackLight', true);
    if (presses.includes(picture - 2)) stage.input.touchAction('attackLight', false);
    stage.step();
    const seen = stage.seen();
    const me = seen.find((s) => s.id === stage.me)?.view;
    const foe = seen.find((s) => s.id !== stage.me);
    if (!me || !foe) continue;
    foe.view.character!.fallsClear(); // as `PlayerView` has every enemy of the game
    if (foe.action !== 'DEFEATED') continue;
    falls++;
    foe.view.root.updateWorldMatrix(true, true);
    me.root.updateWorldMatrix(true, true);
    const mine = legs(me.root);
    const near = Math.min(...legs(foe.view.root).flatMap((p) => mine.map((q) => p.distanceTo(q))));
    expect.soft(near, `picture ${falls} of the fall`).toBeGreaterThan(APART);
  }
  stage.dispose();
  expect(falls).toBe(PICTURES);
});
