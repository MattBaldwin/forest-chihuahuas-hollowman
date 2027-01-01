/**
 * One who has clawed at somebody stands on both feet again at once, struck or not (#310). The Hollowed
 * stood on one leg with the other thigh level for up to 22 pictures of a film: the recorded blow lifts
 * that foot on its way back, and the way back is stretched to the enemy's own pause.
 */
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** An ankle this high (m) is off the ground: standing it is at 0.024. */
const UP = 0.09;
/** So many pictures the longest step of a stagger takes, the hit pause among them. */
const STEP = 5;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('a Hollowed, out of its claw', () => {
  it.each([
    ['not struck', null, 1.6],
    ['struck early', 0.4, 1.3],
    ['struck in it', 0.8, 1.6],
    ['struck late', 1.2, 1.3],
  ] as const)('%s: neither foot hangs in the air', async (_, first, ahead) => {
    const stage = await fightStage({
      foes: [{ ahead, right: 0 }],
      fps: FPS,
      weapon: null,
      assist: true,
      foe: 'enemy.hollowed',
      health: 60,
    });
    const at = new Vector3();
    const up = [0, 0];
    let longest = 0;
    let blows = 0;
    let before = 4;
    for (let f = -6; f < 5 * FPS; f++) {
      const t = f / FPS;
      stage.input.touchAction('jump', f === -6 || f === -5);
      stage.input.touchAction(
        'attackLight',
        first !== null && t >= first && (t - first) % 0.36 < 0.07,
      );
      stage.step();
      const him = stage.seen().find((s) => s.id !== stage.me);
      if (!him) continue;
      if (him.action === 'DEFEATED') break;
      const swing = him.view.character!.swing;
      const phase = swing?.motion === 'forehand' ? swing.phase : 4;
      if (phase >= 2.1 && before < 2.1) blows++;
      before = phase;
      him.view.root.updateWorldMatrix(true, true);
      ['FootL', 'FootR'].forEach((name, i) => {
        const high = him.view.root.getObjectByName(name)!.getWorldPosition(at).y > UP;
        // (Its next blow lifts them of its own.)
        up[i] = high && phase >= 2.1 && (swing === null || phase < 4) ? up[i]! + 1 : 0;
        longest = Math.max(longest, up[i]!);
      });
    }
    stage.dispose();
    expect(blows, 'it clawed').toBeGreaterThan(0);
    expect(longest, 'pictures on one leg').toBeLessThanOrEqual(STEP);
  });
});
