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
import {
  TEST_TRUNK_HEIGHT,
  TEST_TRUNK_RADIUS,
  TEST_WALL,
  TEST_WORLD_SIZE,
  testTerrainHeight,
  testTrees,
} from '@fch/sim/test-arena';

export {
  TEST_WALL,
  TEST_WORLD_SIZE,
  testStaticWorld,
  testTerrainHeight,
  testTrees,
} from '@fch/sim/test-arena';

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
  const trunkGeo = track(new CylinderGeometry(0.18, TEST_TRUNK_RADIUS, TEST_TRUNK_HEIGHT, 8));
  const canopyGeo = track(new ConeGeometry(1.8, 5, 8));
  for (const { x, z } of testTrees(seed)) {
    const y = testTerrainHeight(x, z);
    const trunk = new Mesh(trunkGeo, barkMat);
    trunk.position.set(x, y + TEST_TRUNK_HEIGHT / 2 - 0.1, z);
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
