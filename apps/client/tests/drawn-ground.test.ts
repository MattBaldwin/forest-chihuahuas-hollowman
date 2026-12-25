/** Feet are fitted to `surfaceAt` (#262), so it has to be the ground the player sees. */
import type { WorldData } from '@fch/worldgen';
import { MeshStandardMaterial, Raycaster, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { zones } from '../src/world';
import { createTerrainView } from '../src/scenes/terrain-view';

// Painting the ground's textures takes a second, and only its shape matters here.
vi.mock(import('../src/scenes/flora/materials'), async (original) => ({
  ...(await original()),
  createGroundMaterial: () => new MeshStandardMaterial(),
}));

const CELLS = 64;
const CELL_SIZE = 2;

/** Hills and nothing else: 128 m square, several chunks. A generated world takes seconds. */
function hills(): WorldData {
  const w = CELLS + 1;
  const heights = new Float32Array(w * w);
  for (let row = 0; row < w; row++) {
    for (let col = 0; col < w; col++) {
      // Broad slopes up to about 40%, with a twist inside each cell, which is where the two differ.
      heights[row * w + col] =
        5 * Math.sin(col / 9) * Math.cos(row / 11) + 0.4 * Math.sin(col * 1.7 + row * 2.3);
    }
  }
  const ring = zones()[0]!;
  return {
    version: 1,
    seed: 'hills',
    radius: 50,
    campClearingRadius: 10,
    zones: [
      {
        id: ring.id,
        ring: 1,
        innerRadius: 0,
        outerRadius: 50,
        difficulty: ring.difficulty,
        lootTier: ring.lootTier,
      },
    ],
    heightmap: { rows: CELLS, cols: CELLS, heights, cellSize: CELL_SIZE, centerX: 0, centerZ: 0 },
    features: [],
    logs: [],
    trails: [],
  } as Partial<WorldData> as WorldData;
}

it('surfaceAt is the height of the drawn terrain mesh, on hills too', () => {
  const terrain = createTerrainView(hills(), zones());
  terrain.root.updateMatrixWorld(true);
  const ground = terrain.root.children.filter((o) => o.name === 'terrain-chunk');
  expect(ground.length).toBeGreaterThan(1);
  const ray = new Raycaster();
  const down = new Vector3(0, -1, 0);
  let worst = 0;
  let smoothed = 0;
  for (let i = 0; i < 400; i++) {
    const r = 62 * Math.sqrt((i + 0.5) / 400);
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
});
