import { Object3D, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Trunk } from '../src/characters/arm-stop';
import { roomAhead } from '../src/characters/room-ahead';
import { fightStage } from './fixtures/fight-stage';

/** Somebody `ahead` of the origin and `aside` of it, their neck leaning `lean` towards it (m). */
function body(ahead: number, aside = 0, lean = 0, low = 0.8): Trunk {
  const [hips, head] = [new Object3D(), new Object3D()];
  hips.position.set(aside, low, -ahead);
  head.position.set(aside, low + 0.6, -ahead + lean);
  return { hips, head };
}

/** How far a body that lunges can go before its chest is in another's (#310). */
describe('roomAhead', () => {
  // The models load here, not on the first case's time.
  beforeAll(async () =>
    (
      await fightStage({ foe: 'enemy.hollowed', foes: [{ ahead: 2, right: 0 }], fps: 30 })
    ).dispose(),
  );

  const root = new Object3D();
  const me = body(0);
  const room = (...others: Trunk[]) =>
    roomAhead(
      root,
      me,
      others.map((trunk) => ({ trunk })),
    );

  it('is what is left between the two chests', () => {
    expect(room(body(1))).toBeCloseTo(0.67, 1);
    // One who strikes back leans towards the blow.
    expect(room(body(1)) - room(body(1, 0, 0.3))).toBeCloseTo(0.3, 5);
    expect(room(body(2), body(1))).toBe(room(body(1)));
  });

  it('is not limited by who stands beside, behind, or far above', () => {
    expect(room()).toBe(Infinity);
    expect(room(me)).toBe(Infinity);
    expect(room(body(-1))).toBe(Infinity);
    expect(room(body(1, 0.5))).toBe(Infinity);
    expect(room(body(1, 0, 0, 1.5))).toBe(Infinity);
  });
});

/** Hips to hips, over the first blows of five Rattlers: they stood inside the player's legs (#310). */
it('keeps knee-high attackers out of the legs they strike at', async () => {
  const stage = await fightStage({
    foe: 'enemy.rattler',
    foes: [
      { ahead: 2.4, right: 0 },
      { ahead: 2.6, right: 1.6 },
      { ahead: 2.6, right: -1.6 },
      { ahead: 3.6, right: 0.8 },
      { ahead: 3.6, right: -0.8 },
    ],
  });
  const mine = new Vector3();
  const its = new Vector3();
  let least = Infinity;
  let blows = 0;
  for (let f = -30; f < 150; f++) {
    if (f === -30) stage.input.touchAction('jump', true);
    if (f === -28) stage.input.touchAction('jump', false);
    stage.step();
    if (f < 0) continue;
    const seen = stage.seen();
    const me = seen.find((s) => s.id === stage.me)!;
    me.view.character!.body.getObjectByName('Hips')!.getWorldPosition(mine);
    for (const s of seen) {
      if (s === me || !s.view.character!.swing || s.action === 'DEFEATED') continue;
      s.view.character!.body.getObjectByName('Hips')!.getWorldPosition(its);
      least = Math.min(least, Math.hypot(its.x - mine.x, its.z - mine.z));
      blows++;
    }
  }
  stage.dispose();
  expect(blows).toBeGreaterThan(20);
  expect(least).toBeGreaterThan(0.24);
}, 20_000);
