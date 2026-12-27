import type { SimEvent } from '@fch/protocol';
import { Vector3 } from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;

/** Between the hand that struck and the flash drawn for its blow, on the frame of the hit (m). */
const APART = 0.12;

/**
 * Whoever is hunted seldom stands still for the blow: it falls on somebody walking off, who is
 * drawn a step further on than the sim has them. The hand must be where the flash and the blood
 * are, not an arm's length short of it. (Every claw motion strikes with the right hand.)
 */
describe('claws at somebody walking away', () => {
  // The models and the physics load once: not on the first case's time.
  beforeAll(async () =>
    (
      await fightStage({ foe: 'enemy.hollowed', foes: [{ ahead: 2, right: 0 }], fps: FPS })
    ).dispose(),
  );
  afterEach(() => vi.restoreAllMocks());

  // (One test per way they go, so that none runs into the time limit.)
  it.each(
    ['enemy.hollowed', 'enemy.rattler'].flatMap((foe) =>
      [
        ['away', 0, 1],
        ['to one side', 1, 0],
        ['to the other', -1, 0],
      ].map(([way, right, back]) => [foe, way, right, back] as [string, string, number, number]),
    ),
  )('%s, %s: the hand is at the flash', async (foe, _way, right, back) => {
    let blows = 0;
    for (const ahead of [1.3, 1.6, 2, 2.4]) {
      const stage = await fightStage({ foe, foes: [{ ahead, right: 0 }], fps: FPS });
      const hits: string[] = [];
      stage.session.onEvents((es) => {
        for (const e of es as readonly SimEvent[])
          if (e.type === 'ENTITY_DAMAGED' && e.entityId === stage.me) hits.push(String(e.sourceId));
      });
      const flashes: Vector3[] = [];
      vi.spyOn(
        stage.presenter as unknown as { flashAt: (at: Vector3) => void },
        'flashAt',
      ).mockImplementation((at: Vector3) => void flashes.push(at.clone()));
      for (let f = 0; f < 6 * FPS; f++) {
        if (f === 0) stage.input.touchAction('jump', true);
        if (f === 2) stage.input.touchAction('jump', false);
        if (f === 5) stage.input.setTouchMove(right, -back, false);
        hits.length = flashes.length = 0;
        stage.step();
        for (const [i, by] of hits.entries()) {
          const claws = stage.seen().find((s) => String(s.id) === by)!.view.character!;
          const apart = claws.palmAt(new Vector3()).distanceTo(flashes[i]!);
          expect(apart, `from ${ahead} m, stick ${right}/${-back}, frame ${f}`).toBeLessThan(APART);
          blows++;
        }
      }
      stage.dispose();
      vi.restoreAllMocks();
    }
    // Or nothing was looked at.
    expect(blows).toBeGreaterThan(3);
  });
});
