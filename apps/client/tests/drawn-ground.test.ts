/** Feet are fitted to `surfaceAt` (#262), so it has to be the ground the player sees. */
import { Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { worldForSeed, zones } from '../src/world';
import { createTerrainView } from '../src/scenes/terrain-view';

// Builds a whole world's terrain (about 4 s alone), so it needs more than vitest's default 5 s
// when the workspace's suites run side by side; the other whole-world tests set theirs too.
it('surfaceAt is the height of the drawn terrain mesh, on hills too', () => {
  const terrain = createTerrainView(worldForSeed('client-terrain'), zones());
  terrain.root.updateMatrixWorld(true);
  const ground = terrain.root.children.filter((o) => o.name === 'terrain-chunk');
  const ray = new Raycaster();
  const down = new Vector3(0, -1, 0);
  let worst = 0;
  let smoothed = 0;
  for (let i = 0; i < 400; i++) {
    // Spread over the first 200 m round the camp.
    const r = 200 * Math.sqrt((i + 0.5) / 400);
    const x = Math.cos(i * 2.399) * r;
    const z = Math.sin(i * 2.399) * r;
    ray.set(new Vector3(x, 500, z), down);
    const hit = ray.intersectObjects(ground, false)[0]!;
    worst = Math.max(worst, Math.abs(terrain.surfaceAt(x, z) - hit.point.y));
    smoothed = Math.max(smoothed, Math.abs(terrain.heightAt(x, z) - hit.point.y));
  }
  expect(worst, 'surfaceAt off the mesh (m)').toBeLessThan(0.005);
  // The smoothed height is off by more than a shoe's sole somewhere: why feet don't use it.
  expect(smoothed).toBeGreaterThan(0.05);
  terrain.dispose();
}, 60_000);
