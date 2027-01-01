import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';
import { fromSkin } from './fixtures/skin-depth';

/*
 * The flash and the first blood come from where the blow lands (#310). Reviewers of the films saw a
 * punch to the chin bleed beside the neck.
 */
const NEAR = 0.1;
const FPS = 30;
const ALL = [0.4, 0.72, 1.04, 2.2, 2.52, 2.84];

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe.each([null, 'item.rock', 'item.stick'])('struck with %s', (weapon) => {
  it.each(
    (['attackLight', 'attackHeavy'] as const).flatMap((button) =>
      [-100, -50, 0, 50, 100].map((round) => ({ button, round })),
    ),
  )('$button at one $round degrees round', async ({ button, round }) => {
    const turn = (round * Math.PI) / 180;
    const stage = await fightStage({
      // (The first of them stands straight ahead, whatever is asked: out of the way.)
      foes: [
        { ahead: 8, right: 0 },
        { ahead: 1.2 * Math.cos(turn), right: 1.2 * Math.sin(turn) },
      ],
      weapon,
      fps: FPS,
      assist: true,
      health: 1000,
    });
    type Spawned = { x: number; y: number; z: number };
    const presenter = stage.presenter as unknown as Record<
      'flash' | 'blood' | 'drops',
      { spawn(p: Spawned): void }
    > & { damaged(e: { entityId: number }): void };
    let on: number | null = null;
    let from: { what: string; at: Vector3 }[] = [];
    for (const what of ['flash', 'blood', 'drops'] as const) {
      const pool = presenter[what];
      const spawn = pool.spawn.bind(pool);
      pool.spawn = (p) => {
        if (on !== null) from.push({ what, at: new Vector3(p.x, p.y, p.z) });
        spawn(p);
      };
    }
    const damaged = presenter.damaged.bind(presenter);
    let hit: number | null = null;
    presenter.damaged = (e) => {
      on = hit = e.entityId;
      damaged(e);
      on = null;
    };
    const [a, b, near] = [new Vector3(), new Vector3(), new Vector3()];
    let hits = 0;
    const holds = button === 'attackLight' ? 0.07 : 0.3;
    for (let f = -FPS; f < 3.6 * FPS; f++) {
      const t = f / FPS;
      stage.input.touchAction(
        button,
        (button === 'attackLight' ? ALL : [0.4, 2]).some((p) => t >= p && t < p + holds),
      );
      from = [];
      hit = null;
      stage.step();
      if (hit === null) continue;
      hits++;
      const seen = stage.seen();
      const { character } = seen.find((s) => s.id === stage.me)!.view;
      const them = seen.find((s) => (s.id as number) === hit)!.view.character!;
      expect(from.length).toBeGreaterThan(3);
      character!.weaponAt(0, a);
      character!.weaponAt(1, b);
      b.sub(a);
      for (const { what, at } of from) {
        const along = Math.min(1, Math.max(0, near.subVectors(at, a).dot(b) / b.lengthSq()));
        const off = near.copy(a).addScaledVector(b, along).distanceTo(at);
        expect.soft(off, `picture ${f}: ${what}, metres from what strikes`).toBeLessThan(NEAR);
        expect
          .soft(fromSkin(at, them.body), `picture ${f}: ${what}, metres from the skin`)
          .toBeLessThan(NEAR);
      }
    }
    stage.dispose();
    expect(hits).toBeGreaterThan(1);
  });
});
