import { createRng } from '@fch/shared';
import type { StaticWorldData } from '@fch/sim';
import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
} from 'three';

/**
 * A throwaway test world for the camera and characters: rolling terrain, a stand of trees
 * and a wall, so collision pull-in can be seen. Replaced by worldgen terrain later.
 */
export interface TestWorld {
  root: Group;
  /** Everything the camera must not clip into. */
  collidables: Object3D[];
  heightAt(x: number, z: number): number;
  dispose(): void;
}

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
const TRUNK_HEIGHT = 6;
const TRUNK_RADIUS = 0.3;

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
        shape: { type: 'CYLINDER' as const, halfHeight: TRUNK_HEIGHT / 2, radius: TRUNK_RADIUS },
        position: { x: t.x, y: testTerrainHeight(t.x, t.z) + TRUNK_HEIGHT / 2 - 0.1, z: t.z },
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

export function createTestWorld(seed = 'camera-test'): TestWorld {
  const root = new Group();
  const collidables: Object3D[] = [];
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(d: T): T => (disposables.push(d), d);

  const terrainGeo = track(new PlaneGeometry(TEST_WORLD_SIZE, TEST_WORLD_SIZE, 80, 80));
  terrainGeo.rotateX(-Math.PI / 2);
  const pos = terrainGeo.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, testTerrainHeight(pos.getX(i), pos.getZ(i)));
  }
  terrainGeo.computeVertexNormals();
  terrainGeo.computeBoundingSphere();
  const terrain = new Mesh(terrainGeo, track(new MeshStandardMaterial({ color: '#1a1d17' })));
  root.add(terrain);
  collidables.push(terrain);

  const barkMat = track(new MeshStandardMaterial({ color: '#2b2118' }));
  const leafMat = track(new MeshStandardMaterial({ color: '#16241a' }));
  const trunkGeo = track(new CylinderGeometry(0.18, TRUNK_RADIUS, TRUNK_HEIGHT, 8));
  const canopyGeo = track(new ConeGeometry(1.8, 5, 8));
  for (const { x, z } of testTrees(seed)) {
    const y = testTerrainHeight(x, z);
    const trunk = new Mesh(trunkGeo, barkMat);
    trunk.position.set(x, y + TRUNK_HEIGHT / 2 - 0.1, z);
    const canopy = new Mesh(canopyGeo, leafMat);
    canopy.position.set(x, y + 6, z);
    root.add(trunk, canopy);
    collidables.push(trunk, canopy);
  }

  const wallGeo = track(new BoxGeometry(TEST_WALL.width, TEST_WALL.height, TEST_WALL.depth));
  const wall = new Mesh(wallGeo, track(new MeshStandardMaterial({ color: '#3a3833' })));
  wall.position.set(TEST_WALL.x, testTerrainHeight(TEST_WALL.x, TEST_WALL.z) + 1.2, TEST_WALL.z);
  root.add(wall);
  collidables.push(wall);

  return {
    root,
    collidables,
    heightAt: testTerrainHeight,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
