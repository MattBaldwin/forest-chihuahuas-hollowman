import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** The fall is over by then, and what comes after it (pictures). */
const DOWN = 42;

/** How far `p` is from the line a to b, seen from above (m). */
function besides(p: Vector3, a: Vector3, b: Vector3) {
  const d = new Vector3().subVectors(b, a).setY(0);
  const t = Math.min(1, Math.max(0, new Vector3().subVectors(p, a).setY(0).dot(d) / d.lengthSq()));
  return new Vector3().subVectors(p, a).setY(0).addScaledVector(d, -t).length();
}

/**
 * One struck down at arm's length went over forward, through the legs of whoever struck it (seen in
 * two films of the fists, #310).
 */
describe('one struck down at arm’s length', () => {
  beforeAll(async () =>
    (
      await fightStage({ foe: 'enemy.hollowed', foes: [{ ahead: 2, right: 0 }], fps: 30 })
    ).dispose(),
  );

  it.each([
    ['bare hands', null, 0.7],
    ['bare hands', null, 1],
    ['a stick', 'item.stick', 1.2],
  ] as const)('comes down clear of the player: %s (%s), from %f m', async (_, weapon, ahead) => {
    const stage = await fightStage({
      foe: 'enemy.hollowed',
      foes: [{ ahead, right: 0 }],
      weapon,
      fps: FPS,
    } as never);
    const at = (
      view: { character: { body: { getObjectByName(n: string): unknown } } | null },
      name: string,
    ) =>
      (
        view.character!.body.getObjectByName(name) as { getWorldPosition(v: Vector3): Vector3 }
      ).getWorldPosition(new Vector3());
    let fell = -1;
    let nearest = Infinity;
    let slid = 0;
    let headWent = Infinity;
    let stood: { head: Vector3; way: Vector3 } | null = null;
    let low = Infinity;
    let headFrom = 0;
    let feetFrom = 0;
    let last: Vector3 | null = null;
    for (let f = -30; f < 40 * FPS && (fell < 0 || f - fell < DOWN); f++) {
      stage.input.touchAction('jump', f === -30 || f === -29);
      stage.input.touchAction('attackLight', fell < 0 && f > 5 && f % 6 < 2);
      stage.step();
      const seen = stage.seen();
      // (As `PlayerView` has every enemy of the game.)
      for (const { kind, view } of seen) if (kind === 'ENEMY') view.character?.fallsClear();
      const foe = seen.find((s) => s.kind === 'ENEMY' && s.action === 'DEFEATED');
      const me = seen.find((s) => s.kind === 'PLAYER')!;
      if (!foe) continue;
      if (fell < 0) fell = f;
      const hips = at(foe.view as never, 'Hips');
      if (last) slid = Math.max(slid, Math.hypot(hips.x - last.x, hips.z - last.z));
      last = hips;
      const head = at(foe.view as never, 'Head');
      const from = at(me.view as never, 'Hips');
      const off = (p: Vector3) => Math.hypot(p.x - from.x, p.z - from.z);
      stood ??= { head, way: hips.clone().sub(from).setY(0).normalize() };
      // It goes with the blow from the first, and never comes back towards whoever struck it.
      if (f - fell === 4) headWent = head.clone().sub(stood.head).dot(stood.way);
      if (f - fell === DOWN - 1) {
        headFrom = off(head);
        feetFrom = Math.max(
          off(at(foe.view as never, 'FootL')),
          off(at(foe.view as never, 'FootR')),
        );
        low = hips.y;
      }
      if (f - fell < 24) continue;
      for (const of of ['Hips', 'FootL', 'FootR'])
        for (const end of ['Head', 'FootL', 'FootR']) {
          const p = at(me.view as never, of);
          nearest = Math.min(nearest, besides(p, hips, at(foe.view as never, end)));
        }
    }
    stage.dispose();
    expect(fell, 'it was struck down').toBeGreaterThan(0);
    expect(nearest, 'clear of the player').toBeGreaterThan(0.6);
    expect(headWent, 'its head goes away from the blow').toBeGreaterThan(0.1);
    expect(headFrom, 'it lies away from the player, feet to them').toBeGreaterThan(feetFrom + 0.5);
    expect(low, 'on the ground, not over it: its hips').toBeLessThan(0.2);
    expect(slid, 'nobody pulls it: hips in one picture').toBeLessThan(0.14);
  });
});
