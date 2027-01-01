/** Beaten down with bare fists, whoever falls keeps both arms (#310); a stick may still take one. */
import { expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const PARTS = ['UpperArm.L', 'UpperArm.R', 'Head'] as const;

async function beaten(weapon: null | undefined) {
  const stage = await fightStage({
    fps: 30,
    foes: [{ ahead: 1.3, right: 0 }],
    health: 12,
    ...(weapon === null ? { weapon } : {}),
  });
  let off = false;
  let down = false;
  for (let f = -10; f < 75; f++) {
    stage.input.touchAction('attackLight', f >= 12 && (f - 12) % 11 < 2);
    stage.step();
    const them = stage.seen().find((s) => s.id !== stage.me);
    if (!them) continue;
    down ||= them.action === 'DEFEATED';
    off ||= PARTS.some((p) => them.view.character!.isSevered(p));
  }
  stage.dispose();
  return { down, off };
}

it('a fist takes nothing off', async () => {
  expect(await beaten(null)).toEqual({ down: true, off: false });
});

it('a stick may', async () => {
  expect(await beaten(undefined)).toEqual({ down: true, off: true });
});
