import { createRng } from '@fch/shared';
import {
  BoxGeometry,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
} from 'three';

/**
 * A throwaway test world for the camera (#12): rolling terrain, a stand of trees
 * and a wall, so collision pull-in can be seen. Replaced by worldgen terrain later.
 */
export interface CameraTestWorld {
  root: Group;
  /** Everything the camera must not clip into. */
  collidables: Object3D[];
  /** The stand-in player body. */
  player: Mesh;
  heightAt(x: number, z: number): number;
  dispose(): void;
}

export const TEST_WORLD_SIZE = 80;

export function testTerrainHeight(x: number, z: number): number {
  return 1.2 * Math.sin(x * 0.15) * Math.cos(z * 0.12) + 0.5 * Math.sin(x * 0.4 + z * 0.3);
}

export function createCameraTestWorld(seed = 'camera-test'): CameraTestWorld {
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
  const trunkGeo = track(new CylinderGeometry(0.18, 0.3, 6, 8));
  const canopyGeo = track(new ConeGeometry(1.8, 5, 8));
  const rng = createRng(seed);
  for (let i = 0; i < 70; i++) {
    const x = rng.float(-35, 35);
    const z = rng.float(-35, 35);
    if (Math.hypot(x, z) < 3) continue;
    const y = testTerrainHeight(x, z);
    const trunk = new Mesh(trunkGeo, barkMat);
    trunk.position.set(x, y + 2.9, z);
    const canopy = new Mesh(canopyGeo, leafMat);
    canopy.position.set(x, y + 6, z);
    root.add(trunk, canopy);
    collidables.push(trunk, canopy);
  }

  const wallGeo = track(new BoxGeometry(6, 3, 0.4));
  const wall = new Mesh(wallGeo, track(new MeshStandardMaterial({ color: '#3a3833' })));
  wall.position.set(0, testTerrainHeight(0, 3) + 1.2, 3);
  root.add(wall);
  collidables.push(wall);

  const playerGeo = track(new CapsuleGeometry(0.35, 1.1, 4, 12));
  const player = new Mesh(playerGeo, track(new MeshStandardMaterial({ color: '#c9d8e6' })));
  const nose = new Mesh(track(new BoxGeometry(0.2, 0.2, 0.3)), player.material);
  nose.position.set(0, 0.4, -0.35);
  player.add(nose);
  root.add(player);

  return {
    root,
    collidables,
    player,
    heightAt: testTerrainHeight,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
