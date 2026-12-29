import { Quaternion, Vector3 } from 'three';
import { beforeAll, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * A blow at nothing goes through (#372). It waited for the sim's tick of contact, as one at somebody
 * does: at 30 pictures a second the stick turned 83 degrees, none, and 77.
 */
const FPS = 30;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 14, right: 0 }] })).dispose());

it.each([0, 1, 2])('a stick swung at nothing never stands still mid-blow (%i)', async (off) => {
  const stage = await fightStage({ foes: [{ ahead: 14, right: 0 }], fps: FPS });
  const q = new Quaternion();
  const was = new Vector3();
  const taps = [24 + off, 36 + off];
  let seen = 0;
  for (let i = 0; i < 60; i++) {
    for (const at of taps) {
      if (i === at) stage.input.touchAction('attackLight', true);
      if (i === at + 2) stage.input.touchAction('attackLight', false);
    }
    stage.step();
    const me = stage.seen().find((s) => s.id === stage.me)!;
    me.view.root.updateMatrixWorld(true);
    me.view.root.getObjectByName('HandR')!.getWorldQuaternion(q);
    const along = new Vector3(0, 1, 0).applyQuaternion(q);
    const turn = (along.angleTo(was) * 180) / Math.PI;
    was.copy(along);
    const phase = me.view.character!.swing?.phase ?? 0;
    if (phase < 0.8 || phase > 1.7) continue;
    seen++;
    expect(turn, `frame ${i}, phase ${phase.toFixed(2)}`).toBeGreaterThan(18);
  }
  expect(seen).toBeGreaterThan(4);
  stage.dispose();
});
