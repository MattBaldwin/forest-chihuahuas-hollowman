/**
 * A creature's elbow bends the way elbows do (#440). Drawing its claws back, its forearm lay folded
 * backwards across its own shoulder blade for five pictures before the blow, and whipped out of there:
 * rubber, a reviewer said. Measured from the first picture of the wind-up to the hit, on both arms.
 */
import { Vector3 } from 'three';
import { beforeAll, expect, it } from 'vitest';
import { offItsHinge } from '../src/characters/elbow';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
const DEGREES = 180 / Math.PI;
/** So far off the side it bends to, and so far round in one picture (degrees). */
const OFF = 50;
const TURNS = 45;
/** Straighter than this an arm has no side (degrees). */
const BENT = 35;

// The models load here, not on the first case's time.
beforeAll(async () =>
  (
    await fightStage({ foe: 'enemy.hollowed', trial: true, foes: [{ ahead: 1.3, right: 0 }] })
  ).dispose(),
);

it.each([
  { foe: 'enemy.hollowed', trial: true, ahead: 1.3 },
  { foe: 'enemy.hollowed', trial: false, ahead: 1.3 },
  { foe: 'enemy.bark-skin', trial: false, ahead: 1.35 },
])('$foe, its own sculpt $trial: its arms bend the right way', async ({ foe, trial, ahead }) => {
  const stage = await fightStage({ foe, trial, fps: FPS, foes: [{ ahead, right: 0 }] });
  const was = [new Vector3(), new Vector3()];
  let pictures = 0;
  for (let f = -30; f < 130; f++) {
    if (f === -30) stage.input.touchAction('jump', true);
    if (f === -28) stage.input.touchAction('jump', false);
    stage.step();
    for (const { id, view } of stage.seen()) {
      const { swing, body } = view.character!;
      if (id === stage.me) continue;
      const winds = swing !== null && swing !== undefined && swing.phase <= 1;
      if (winds) pictures++;
      (['L', 'R'] as const).forEach((s, i) => {
        const joints = ['UpperArm', 'LowerArm', 'Hand'].map((n) => body.getObjectByName(n + s)!);
        const [top, mid, hand] = joints.map((j) => j.getWorldPosition(new Vector3()));
        const fore = hand!.sub(mid!).normalize();
        const turned = fore.angleTo(was[i]!) * DEGREES;
        was[i]!.copy(fore);
        if (!winds || pictures === 1) return;
        const what = `frame ${f}, phase ${swing.phase.toFixed(2)}, ${s}`;
        expect.soft(turned, `${what}: turns in one picture`).toBeLessThan(TURNS);
        if (mid!.sub(top!).angleTo(fore) * DEGREES < BENT) return;
        const off = offItsHinge(joints as never, s === 'L' ? 1 : -1) * DEGREES;
        expect.soft(Math.abs(off), `${what}: off the side it bends to`).toBeLessThan(OFF);
      });
    }
  }
  stage.dispose();
  expect(pictures).toBeGreaterThan(10);
});
