/**
 * One struck down is on the ground all the way (#440). Felled bent double, the whole body hung up to
 * 25 cm over the grass for seven pictures, and had its feet 12 cm in the ground before that: its fall
 * was carried by one stiff arm, and what else posed the body had moved that arm. Measured on every vertex,
 * in the bodies the game draws.
 */
import { type SkinnedMesh, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** What it may be off the ground, over it or in it (m). */
const OVER = 0.03;
const IN = 0.04;
const FALLS = 20;

const v = new Vector3();
function lowest(root: { traverse(each: (o: never) => void): void }): number {
  let low = Infinity;
  root.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible) return;
    mesh.skeleton.update();
    for (let i = 0; i < mesh.geometry.attributes.position!.count; i += 2)
      low = Math.min(low, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y);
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
    ].map((fight) => ({ trial, ...fight })),
  ),
)('$weapon, $health, its own sculpt $trial: it never hangs over the ground', async (fight) => {
  const stage = await fightStage({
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
  while (stage.t < 8 && down < FALLS) {
    const f = Math.round(stage.t * FPS);
    if (presses.some((p) => f % 90 === p)) stage.input.touchAction('attackLight', true);
    if (presses.some((p) => f % 90 === p + 2)) stage.input.touchAction('attackLight', false);
    stage.step();
    for (const { id, action, view } of stage.seen()) {
      if (id === stage.me) continue;
      view.character!.fallsClear();
      if (action !== 'DEFEATED') continue;
      down++;
      view.root.updateWorldMatrix(true, true);
      const low = lowest(view.root as never);
      expect.soft(low, `picture ${down} of the fall: over it (m)`).toBeLessThan(OVER);
      expect.soft(-low, `picture ${down} of the fall: in it (m)`).toBeLessThan(IN);
    }
  }
  stage.dispose();
  expect(down).toBe(FALLS);
});
