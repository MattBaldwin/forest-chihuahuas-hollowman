/**
 * The placeholder test arena: rolling terrain, a stand of trees and a wall. The server room,
 * the single-player sim and the client renderer all build from this data, so collision and
 * visuals agree. Replaced by worldgen terrain later.
 *
 * Imported from `@fch/sim/test-arena` (not the package root) so the client can draw the arena
 * without pulling the physics WASM into its main bundle.
 */
import { createRng } from '@fch/shared';
import type { StaticWorldData } from './physics/static-world';

export const TEST_WORLD_SIZE = 80;

export function testTerrainHeight(x: number, z: number): number {
  return 1.2 * Math.sin(x * 0.15) * Math.cos(z * 0.12) + 0.5 * Math.sin(x * 0.4 + z * 0.3);
}

export interface TestTree {
  x: number;
  z: number;
}

/** Tree positions for the test world (seeded, so the sim and the renderer agree). */
export function testTrees(seed = 'camera-test'): TestTree[] {
  const rng = createRng(seed);
  const trees: TestTree[] = [];
  for (let i = 0; i < 70; i++) {
    const x = rng.float(-35, 35);
    const z = rng.float(-35, 35);
    if (Math.hypot(x, z) >= 3) trees.push({ x, z });
  }
  return trees;
}

export const TEST_WALL = { x: 0, z: 5, width: 6, height: 3, depth: 0.4 } as const;
export const TEST_TRUNK_HEIGHT = 6;
export const TEST_TRUNK_RADIUS = 0.3;

/** The same world as collision data for the sim. */
export function testStaticWorld(seed = 'camera-test'): StaticWorldData {
  const cells = TEST_WORLD_SIZE;
  const heights: number[] = [];
  const half = TEST_WORLD_SIZE / 2;
  for (let row = 0; row <= cells; row++) {
    for (let col = 0; col <= cells; col++) heights.push(testTerrainHeight(col - half, row - half));
  }
  return {
    heightfields: [{ rows: cells, cols: cells, heights, cellSize: 1, centerX: 0, centerZ: 0 }],
    primitives: [
      ...testTrees(seed).map((t) => ({
        shape: {
          type: 'CYLINDER' as const,
          halfHeight: TEST_TRUNK_HEIGHT / 2,
          radius: TEST_TRUNK_RADIUS,
        },
        position: { x: t.x, y: testTerrainHeight(t.x, t.z) + TEST_TRUNK_HEIGHT / 2 - 0.1, z: t.z },
      })),
      {
        shape: {
          type: 'BOX' as const,
          halfExtents: { x: TEST_WALL.width / 2, y: TEST_WALL.height / 2, z: TEST_WALL.depth / 2 },
        },
        position: {
          x: TEST_WALL.x,
          y: testTerrainHeight(TEST_WALL.x, TEST_WALL.z) + 1.2,
          z: TEST_WALL.z,
        },
      },
    ],
  };
}
