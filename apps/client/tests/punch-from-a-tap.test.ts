import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * A punch at somebody behind or beside a walking player, from a real tap (#393). A tap is known to be
 * one only as the finger lifts, two or three pictures in, but the blow is drawn from the touch. It
 * was told whom it is for only at the lift: the fist was out before the body was round, 80 to 100
 * degrees off, and they bled on the other side.
 */
const FPS = 30;
/** Pictures the finger stays down in a tap. */
const DOWN = 2;
const wrapped = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Every punch of a walk away from them that lands: how far off them the fist went (rad), the turn at the touch,
 * and the most of the way out it did in one picture (1: all of the wind-up and the strike).
 */
async function walk(way: number, later: number, ahead = 2.6, light = false) {
  const stage = await fightStage({
    foe: 'enemy.hollowed',
    foes: [{ ahead, right: 0 }],
    fps: FPS,
    weapon: null,
    light,
    assist: true,
  });
  const taps = [0.8, 1.2, 1.6].map((t) => Math.round(t * FPS) + later);
  const fist = new Vector3();
  const chest = new Vector3();
  const contacts: { f: number; off: number }[] = [];
  const hits: number[] = [];
  let picture = 0;
  const presenter = stage.presenter as unknown as { damaged(e: { sourceId: unknown }): void };
  const { damaged } = presenter;
  presenter.damaged = (e) => {
    if (e.sourceId === stage.me) hits.push(picture);
    damaged.call(presenter, e);
  };
  let step = 0;
  let phase = 9;
  let yaw = 0;
  let turned = 0;
  for (let f = -FPS; f < 2.4 * FPS; f++) {
    picture = f;
    // (The first press brings the enemy.)
    stage.input.touchAction('jump', f < 2 - FPS);
    if (taps.includes(f)) stage.input.touchReady('attackLight', true);
    if (taps.includes(f - DOWN)) {
      stage.input.touchReady('attackLight', false);
      stage.input.touchAction('attackLight', true);
      stage.input.touchAction('attackLight', false);
    }
    const walks = f >= 0.3 * FPS;
    stage.input.setTouchMove(walks ? Math.sin(way) : 0, walks ? Math.cos(way) : 0, false);
    stage.step();
    const seen = stage.seen();
    const me = seen.find((s) => s.id === stage.me)!;
    const them = seen.find((s) => s.id !== stage.me);
    const { root } = me.view;
    if (f === taps[0]) turned = Math.abs(wrapped(root.rotation.y - yaw));
    yaw = root.rotation.y;
    const now = me.view.character!.swing?.phase ?? 9;
    if (them && phase < 1 && now >= 1 && now < 3) {
      me.view.character!.weaponAt(1, fist);
      root.getObjectByName('Chest')!.getWorldPosition(chest);
      const at = them.view.root.position;
      const to = Math.atan2(at.x - root.position.x, at.z - root.position.z);
      const off = Math.abs(wrapped(Math.atan2(fist.x - chest.x, fist.z - chest.z) - to));
      contacts.push({ f, off });
    }
    if (phase > 0.3 && phase < 1 && now > phase) step = Math.max(step, Math.min(now, 1) - phase);
    phase = now;
  }
  stage.dispose();
  // (One who ran by out of reach is a miss, and the fist goes on its own way.)
  const off = contacts.filter((c) => hits.some((h) => Math.abs(h - c.f) <= 3)).map((c) => c.off);
  return { off, turned, step };
}

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('a punch from a tap, walking on', () => {
  // (Before, across the way he walks: 0.38 and 0.43. The last one has them run round him.)
  it.each([
    [0.9, false, 0.3],
    [1.6, false, 0.3],
    [1.6, true, 0.3],
    [-0.9, true, 0.5],
  ])('goes to whom it is for (stick at %s rad, light %s)', async (way, light, within) => {
    let all = 0;
    for (let later = -2; later < 6; later++) {
      const { off, turned } = await walk(way, later, 2.6, light);
      expect(turned, `turns with the touch, ${later}`).toBeGreaterThan(0.1);
      for (const o of off) expect(o, `off them, ${later}`).toBeLessThan(within);
      all += off.length;
    }
    expect(all).toBeGreaterThan(5);
  });

  // (0.12 now, 0.21 before; where it was behind the sim as well, half the way in one picture.)
  it('is seen on its way out, at nobody too', async () => {
    for (let later = 0; later < 3; later++)
      expect((await walk(0.9, later, 9)).step, `${later}`).toBeLessThan(0.16);
  });
});
