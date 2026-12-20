import type { ZoneDef } from '@fch/content';
import { TerrainQueries, type WorldData } from '@fch/worldgen';
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  Sphere,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { createGroundMaterial } from './flora/materials';
import { barkMaps } from './flora/textures';
import { buildTerrainMeshData, type MeshBuffers, type TerrainMeshData } from './terrain-data';

export interface TerrainView {
  root: Group;
  /** Meshes the camera must not clip into. */
  collidables: Object3D[];
  queries: TerrainQueries;
  heightAt(x: number, z: number): number;
  dispose(): void;
}

function geometry(buffers: MeshBuffers): BufferGeometry {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(buffers.position, 3));
  geo.setAttribute('normal', new BufferAttribute(buffers.normal, 3));
  geo.setAttribute('color', new BufferAttribute(buffers.color, 3));
  geo.setIndex(new BufferAttribute(buffers.index, 1));
  const s = buffers.sphere;
  geo.boundingSphere = new Sphere(new Vector3(s[0], s[1], s[2]), s[3]);
  return geo;
}

/**
 * Draws a generated world: the heightmap as chunked meshes whose colours blend between the
 * zones' palettes (rock on steep ground, dark wet earth by water), water surfaces for streams
 * and bogs, and the deadfall logs. Presentation only: every shape comes from `WorldData`, the
 * same data the sim collides with.
 *
 * `mesh` is the terrain's mesh data, built off the main thread by the world worker in the game
 * (#161); without it, it is built here (tests, tools).
 */
export function createTerrainView(
  world: WorldData,
  zones: readonly ZoneDef[],
  renderer?: WebGLRenderer,
  mesh: TerrainMeshData = buildTerrainMeshData(world, zones),
): TerrainView {
  const root = new Group();
  root.name = 'terrain';
  const collidables: Object3D[] = [];
  const disposables: { dispose(): void }[] = [];
  const queries = new TerrainQueries(world);
  const groundMat = createGroundMaterial(renderer);
  const waterMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.12,
    metalness: 0.2,
    transparent: true,
    opacity: 0.86,
  });
  disposables.push(groundMat, waterMat);

  for (const chunk of mesh.chunks) {
    const geo = geometry(chunk);
    geo.setAttribute('uv', new BufferAttribute(chunk.uv, 2));
    const b = chunk.box;
    geo.boundingBox = new Box3(new Vector3(b[0], b[1], b[2]), new Vector3(b[3], b[4], b[5]));
    const ground = new Mesh(geo, groundMat);
    ground.name = 'terrain-chunk';
    root.add(ground);
    collidables.push(ground);
    disposables.push(geo);
    if (chunk.water) {
      const wgeo = geometry(chunk.water);
      const water = new Mesh(wgeo, waterMat);
      water.name = 'water';
      water.renderOrder = 1;
      root.add(water);
      disposables.push(wgeo);
    }
  }

  if (world.logs.length) {
    const logGeo = new CylinderGeometry(1, 1, 1, 7);
    const bark = barkMaps();
    const logMat = new MeshStandardMaterial({
      color: '#5a4636',
      map: bark.map,
      normalMap: bark.normalMap,
      roughness: 0.95,
    });
    disposables.push(logGeo, logMat);
    const logs = new InstancedMesh(logGeo, logMat, world.logs.length);
    logs.name = 'deadfall';
    const m = new Matrix4();
    const q = new Quaternion();
    const p = new Vector3();
    const s = new Vector3();
    const s2 = Math.SQRT1_2;
    world.logs.forEach((log, i) => {
      // Same orientation as the sim's capsule: the cylinder's Y axis along (cos yaw, 0, sin yaw).
      q.set(Math.sin(log.yaw) * s2, 0, -Math.cos(log.yaw) * s2, s2);
      m.compose(p.set(log.x, log.y, log.z), q, s.set(log.radius, log.length, log.radius));
      logs.setMatrixAt(i, m);
    });
    logs.computeBoundingSphere();
    root.add(logs);
    collidables.push(logs);
  }

  return {
    root,
    collidables,
    queries,
    heightAt: (x, z) => queries.heightAt(x, z),
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
