/**
 * A hook and an uppercut are seen on their way (#440). In film the fist went from the hip to the chin in
 * one picture, 65 cm: it was down here, then up there. The blow lands when it did; it sets off sooner.
 */
import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** As far as a fist goes from one picture to the next up to where it lands (m), over its own ground. */
const MOST = 0.52;
/** The pictures looked at before the one it lands in. */
const BEFORE = 3;

it.each([0, 1, 2])('no fist leaps to where it lands, pressed %i pictures later', async (later) => {
  const stage = await fightStage({
    fps: FPS,
    foes: [{ ahead: 1.3, right: 0 }],
    weapon: null,
    health: 900,
    assist: true,
  });
  const presses = [0.4, 0.8, 1.2].map((t) => Math.round(t * FPS) + later);
  const steps: number[] = [];
  const was = new Vector3();
  const leaps: Record<string, number> = {};
  let phase = 0;
  while (stage.t < 2.2) {
    const f = Math.round(stage.t * FPS);
    if (presses.includes(f)) stage.input.touchAction('attackLight', true);
    if (presses.includes(f - 2)) stage.input.touchAction('attackLight', false);
    stage.step();
    const { root, character } = stage.seen().find((s) => s.id === stage.me)!.view;
    root.updateWorldMatrix(true, true);
    const now = root.worldToLocal(root.getObjectByName('HandR')!.getWorldPosition(new Vector3()));
    steps.push(now.distanceTo(was));
    was.copy(now);
    const swing = character!.swing;
    if (swing && swing.phase >= 1 && phase < 1)
      leaps[swing.motion] = Math.max(...steps.slice(-BEFORE));
    phase = swing?.phase ?? 0;
  }
  stage.dispose();
  for (const blow of ['hook', 'uppercut']) {
    expect.soft(leaps[blow], `${blow} (m)`).toBeDefined();
    expect.soft(leaps[blow], `${blow} (m)`).toBeLessThan(MOST);
  }
});
