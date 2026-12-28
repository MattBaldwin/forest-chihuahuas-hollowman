import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * A creature's claws are seen coming (#372): it draws its hand back beside its head and looks at
 * whom it is after. It folded over until its back was flat and its head gone, as if it bowed.
 */
/** The wind-up as the eye has it, once the arm has had time to go up (phases of the swing). */
const DRAWN_BACK = [0.33, 0.6] as const;
/** Hips to head, off upright (degrees). */
const LEANS = 26;
const KINDS = [
  { foe: 'enemy.hollowed', foes: [{ ahead: 2.4, right: 0 }] },
  { foe: 'enemy.bark-skin', foes: [{ ahead: 1.35, right: 0 }] },
];

// The models load here, not on the first case's time.
beforeAll(async () => (await fightStage(KINDS[0]!)).dispose());

describe.each(KINDS)('$foe winds up', ({ foe, foes }) => {
  it('with its head up and its hand over its shoulder', async () => {
    const stage = await fightStage({ foe, foes });
    let frames = 0;
    for (let f = -30; f < 120; f++) {
      if (f === -30) stage.input.touchAction('jump', true);
      if (f === -28) stage.input.touchAction('jump', false);
      stage.step();
      for (const s of stage.seen()) {
        const { body, swing } = s.view.character!;
        if (s.kind !== 'ENEMY' || s.action !== 'LIGHT_ATTACK' || !swing) continue;
        if (swing.phase < DRAWN_BACK[0] || swing.phase > DRAWN_BACK[1]) continue;
        frames++;
        const at = (n: string) => body.getObjectByName(n)!.getWorldPosition(new Vector3());
        const back = at('Head').sub(at('Hips'));
        const lean = (back.angleTo(new Vector3(0, 1, 0)) * 180) / Math.PI;
        expect.soft(lean, `frame ${f}: leans`).toBeLessThan(LEANS);
        const over = at('HandR').y - at('UpperArmR').y;
        expect.soft(over, `frame ${f}: hand over its shoulder (m)`).toBeGreaterThan(0.05);
      }
    }
    stage.dispose();
    expect(frames).toBeGreaterThan(5);
  });
});
