import { Line3, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * Arms stop at the body they strike (#310): in the reviewed fights a Hollowed's arm went through the
 * player's chest to the elbow, blow after blow.
 */
const FPS = 30;

/** How near the hands and forearms of who strikes come to the middle of who they strike (m). */
async function nearest(foes: { ahead: number; right: number }[], taps: number[], seconds: number) {
  const stage = await fightStage({ foe: 'enemy.hollowed', foes, fps: FPS });
  const spine = new Line3();
  const hand = new Vector3();
  const fore = new Vector3();
  const on = new Vector3();
  let least = Infinity;
  let blows = 0;
  for (let f = -FPS; f < seconds * FPS; f++) {
    if (f === 1 - FPS) stage.input.touchAction('jump', true);
    if (f === 3 - FPS) stage.input.touchAction('jump', false);
    if (taps.some((t) => Math.round(t * FPS) === f)) stage.input.touchAction('attackLight', true);
    if (taps.some((t) => Math.round(t * FPS) === f - 2))
      stage.input.touchAction('attackLight', false);
    stage.step();
    if (f < 0) continue;
    const seen = stage.seen().filter((s) => s.action !== 'DEFEATED');
    for (const a of seen) {
      const phase = a.view.character!.swing?.phase ?? 4;
      if (phase < 0.6 || phase > 2) continue;
      for (const b of seen) {
        if (a.kind === b.kind) continue;
        const trunk = b.view.character!.trunk!;
        trunk.hips.getWorldPosition(spine.start);
        trunk.head.getWorldPosition(spine.end);
        for (const side of ['L', 'R']) {
          const { body } = a.view.character!;
          body.getObjectByName(`Hand${side}`)!.getWorldPosition(hand);
          body.getObjectByName(`LowerArm${side}`)!.getWorldPosition(fore).lerp(hand, 0.5);
          for (const p of [hand, fore]) {
            const d = spine.closestPointToPoint(p, true, on).distanceTo(p);
            least = Math.min(least, d);
            if (d < 0.35) blows++;
          }
        }
      }
    }
  }
  stage.dispose();
  return { least, blows };
}

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('arms in a blow', () => {
  it.each([
    [
      'two',
      [
        { ahead: 2, right: 0 },
        { ahead: 2.4, right: 1.6 },
      ],
      [0.8, 1.2, 1.6, 3, 3.4, 3.8],
    ],
    [
      'three, close',
      [
        { ahead: 1.6, right: 0 },
        { ahead: 1.8, right: 1.2 },
        { ahead: 1.8, right: -1.2 },
      ],
      [1.5, 3.1, 4.9],
    ],
  ])('%s: reach the body they strike and do not go through it', async (_name, foes, taps) => {
    const { least, blows } = await nearest(foes, taps, 6);
    expect(blows).toBeGreaterThan(10);
    expect(least).toBeGreaterThan(0.09);
  });
});
