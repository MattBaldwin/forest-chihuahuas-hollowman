/**
 * One struck down is on the ground all the way (#440). Felled bent double, the whole body hung up to
 * 25 cm over the grass for seven pictures, and had its feet 12 cm in the ground before that: its fall
 * was carried by one stiff arm, and what else posed the body had moved that arm. Measured on every fifth vertex,
 * in the bodies the game draws. And nobody lies there with an arm up in the air: what keeps the back of
 * a clawing enemy from whoever it strikes still had hold of the dead.
 */
import { type SkinnedMesh, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** What it may be off the ground, over it or in it (m). */
const OVER = 0.03;
const IN = 0.04;
const FALLS = 30;
/** From then on it lies, and no hand is higher than this over the ground (m). */
const LIES = 24;
const HAND = 0.4;
/** Bent this low as it is struck down (the head, m), it does not straighten up first: no more than this (m). */
const BENT = 1.3;
const RISES = 0.06;

const v = new Vector3();
function lowest(
  root: { traverse(each: (o: never) => void): void },
  ground: (x: number, z: number) => number,
): number {
  let low = Infinity;
  root.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible) return;
    mesh.skeleton.update();
    for (let i = 0; i < mesh.geometry.attributes.position!.count; i += 5) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      low = Math.min(low, v.y - ground(v.x, v.z));
    }
  });
  return low;
}

it.each(
  [true, false].flatMap((trial) =>
    [
      { weapon: null, ahead: 1.3, health: 9, taps: [0.4, 0.8, 1.2, 1.6] },
      { weapon: null, ahead: 1.3, health: 12, taps: [0.4, 0.8, 1.2, 1.6, 2, 2.4] },
      { weapon: 'item.stick', ahead: 1.5, health: 12, taps: [0.4, 0.72, 1.05, 1.9, 2.2, 2.5] },
      { weapon: 'item.stick', ahead: 1.5, health: 20, taps: [0.4, 1.3, 2.2] },
    ].flatMap((fight) => [0, 0.2].map((slope) => ({ trial, slope, ...fight }))),
  ),
)(
  '$weapon, $health, its own sculpt $trial, slope $slope: it never hangs over the ground',
  async (fight) => {
    const ground = (x: number, z: number) => fight.slope * (x - 0.5 * z - 0.6);
    // (What lays a body along a slope keeps its own time.)
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const stage = await fightStage({
      ground,
      fps: FPS,
      foe: 'enemy.hollowed',
      foes: [{ ahead: fight.ahead, right: 0 }],
      weapon: fight.weapon,
      health: fight.health,
      assist: true,
      trial: fight.trial,
    });
    const presses = fight.taps.map((t) => Math.round(t * FPS));
    let down = 0;
    let head = 0;
    while (stage.t < 9 && down < FALLS) {
      const f = Math.round(stage.t * FPS);
      if (presses.some((p) => f % 90 === p)) stage.input.touchAction('attackLight', true);
      if (presses.some((p) => f % 90 === p + 2)) stage.input.touchAction('attackLight', false);
      now += 1000 / FPS;
      stage.step();
      for (const { id, action, view } of stage.seen()) {
        if (id === stage.me) continue;
        view.character!.fallsClear();
        if (action !== 'DEFEATED') continue;
        down++;
        view.root.updateWorldMatrix(true, true);
        const high = view.root.getObjectByName('Head')!.getWorldPosition(v).y;
        if (down === 1) head = high;
        if (head < BENT)
          expect.soft(high - head, `picture ${down}: its head goes up (m)`).toBeLessThan(RISES);
        const low = lowest(view.root as never, ground);
        expect.soft(low, `picture ${down} of the fall: over it (m)`).toBeLessThan(OVER);
        expect.soft(-low, `picture ${down} of the fall: in it (m)`).toBeLessThan(IN);
        if (down < LIES) continue;
        for (const name of ['HandL', 'HandR']) {
          const high = view.root.getObjectByName(name)!.getWorldPosition(v).y - ground(v.x, v.z);
          expect
            .soft(high, `picture ${down}: ${name} of one who lies there (m)`)
            .toBeLessThan(HAND);
        }
      }
    }
    stage.dispose();
    clock.mockRestore();
    expect(down).toBe(FALLS);
  },
);
