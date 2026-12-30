import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/**
 * A player reads a Hollowed's blow from its step into it (#440). It was in its lunge within two
 * pictures (17 and 15 cm), and stood still in the four before the blow landed.
 */
const FPS = 30;
/** A foot on its way goes at least so far in a picture (m); the longest it may go in one. */
const GOES = 0.035;
const FARTHEST = 0.16;

it('a Hollowed takes five pictures or more to step into its blow', async () => {
  const stage = await fightStage({
    foe: 'enemy.hollowed',
    foes: [{ ahead: 1.6, right: 0 }],
    fps: FPS,
    weapon: null,
  });
  const foot = new Vector3();
  const was = new Vector3();
  const steps: number[] = [];
  let landed = 0;
  for (let f = -FPS; f < 6 * FPS && landed === 0; f++) {
    stage.input.touchAction('jump', f < -FPS + 2);
    stage.step();
    const them = stage.seen().find((s) => s.id !== stage.me);
    if (!them) continue;
    them.view.root.getObjectByName('FootR')!.getWorldPosition(foot);
    const swing = them.view.character?.swing;
    if (swing && swing.phase > 0.45 && swing.phase < 1) steps.push(foot.distanceTo(was));
    else if (swing && swing.phase >= 1 && steps.length > 0) landed = f;
    was.copy(foot);
  }
  stage.dispose();
  expect(landed).toBeGreaterThan(0);
  const told = steps.map((s) => (s * 100).toFixed(0)).join(' ');
  expect(
    steps.filter((s) => s > GOES).length,
    `pictures it steps in (cm: ${told})`,
  ).toBeGreaterThanOrEqual(5);
  expect(Math.max(...steps), `m in one picture (cm: ${told})`).toBeLessThan(FARTHEST);
});
