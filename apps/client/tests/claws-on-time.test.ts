import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';
import { fromSkin } from './fixtures/skin-depth';

/*
 * A claw is on the skin on the frame of the damage, not before (#372). It lay there for three frames
 * first, so that the number, the flash and the sound all seemed late.
 */
const FPS = 30;
/** On the skin: as near as it is on the frame of the damage, and so much (m). */
const ON_IT = 0.03;
/** The frame before, the palm is still this far off (m). */
const OFF_IT = 0.06;
const KINDS = [
  { foe: 'enemy.hollowed', ahead: 2 },
  { foe: 'enemy.rattler', ahead: 2.4 },
  { foe: 'enemy.bark-skin', ahead: 1.35 },
];
const BLOWS = 3;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('claws are on time', () => {
  it.each(KINDS)('$foe', async ({ foe, ahead }) => {
    const stage = await fightStage({ foe, foes: [{ ahead, right: 0 }], fps: FPS });
    let hit = false;
    stage.session.onEvents((events) => {
      hit ||= events.some((e) => e.type === 'ENTITY_DAMAGED' && e.entityId === stage.me);
    });
    const palm = new Vector3();
    const gaps: number[] = [];
    let blows = 0;
    for (let f = -FPS; f < 9 * FPS && blows < BLOWS; f++) {
      if (f === -FPS) stage.input.touchAction('jump', true);
      if (f === -FPS + 2) stage.input.touchAction('jump', false);
      hit = false;
      stage.step();
      const seen = stage.seen();
      const me = seen.find((s) => s.id === stage.me)!.view.character!;
      const them = seen.find((s) => s.id !== stage.me)?.view.character;
      gaps.push(them?.swinging ? fromSkin(them.palmAt(palm), me.body) : Infinity);
      if (!hit) continue;
      blows++;
      const at = gaps.at(-1)!;
      expect.soft(at, `frame ${f}: the palm as it hurts (m)`).toBeLessThan(0.1);
      for (const [i, gap] of gaps.slice(-6, -1).entries())
        expect
          .soft(gap, `frame ${f}: ${5 - i} frames before (m)`)
          .toBeGreaterThan(i === 4 ? OFF_IT : at + ON_IT);
    }
    stage.dispose();
    expect(blows).toBe(BLOWS);
  });
});
