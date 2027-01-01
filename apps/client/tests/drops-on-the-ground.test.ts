import { buildStaticPhysics, initPhysics } from '@fch/sim';
import { containerSites } from '@fch/sim/loot-sites';
import { stampWorld, type WorldStamp } from '@fch/worldgen';
import { Object3D, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import { drawnOver, layOn } from '../src/scenes/gathering/world-items-view';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import written from '../src/scenes/look-trial/stamp.json';
import { WOOD } from '../src/scenes/look-trial/steer';
import { worldForSeed } from '../src/world';

/** How far from a container its finds land (m), and a torch: half its length and half its width (m). */
const LANDS = [0.55, 0.7];
const TORCH = [0.15, 0.035] as const;

it('whatever falls out of a container lies on the ground as drawn, not under it', async () => {
  await initPhysics();
  const world = stampWorld(worldForSeed(SINGLE_PLAYER_SEED), written as unknown as WorldStamp);
  const steps = buildStaticPhysics(world);
  let made = steps.next();
  while (!made.done) made = steps.next();
  const { physics } = made.value;
  physics.step();
  const on = drawnOver(world.heightmap, drawnHeight);
  const sites = containerSites(world.pois, gameContent()).filter(
    (c) => Math.hypot((c.x - WOOD.x) / WOOD.rx, (c.z - WOOD.z) / WOOD.rz) < 1,
  );
  expect(sites.length).toBeGreaterThan(3);
  const find = new Object3D();
  const corner = new Vector3();
  for (const site of sites)
    for (let i = 0; i < 24; i++)
      for (const d of LANDS) {
        const a = (i / 24) * 2 * Math.PI;
        const [x, z] = [site.x + Math.sin(a) * d, site.z + Math.cos(a) * d];
        const y = physics.groundHeightAt(x, z)!;
        layOn(find, x, y, z, i * 1.7, on);
        find.updateMatrixWorld();
        for (const [u, v] of [
          [0, 0],
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ] as const) {
          corner.set(u * TORCH[0], 0, v * TORCH[1]).applyMatrix4(find.matrixWorld);
          const over = corner.y - drawnHeight(corner.x, corner.z);
          const where = `${site.container} ${site.x} ${site.z}, ${i} at ${d}`;
          expect(over, where).toBeGreaterThan(-0.01);
          expect(over, where).toBeLessThan(0.05);
        }
      }
}, 60_000);
