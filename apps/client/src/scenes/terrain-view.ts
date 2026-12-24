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
import { createWaterSurface, type WaterSurface } from '../water/water-surface';
import { buildTerrainMeshData, type MeshBuffers, type TerrainMeshData } from './terrain-data';

/** One terrain chunk's meshes and the distances from the camp it spans (for streaming, #31). */
export interface TerrainChunkView {
  /** The ground, and the water surface over it if any. */
  meshes: Mesh[];
  /** Nearest and farthest horizontal distance from the camp, in metres. */
  lo: number;
  hi: number;
}

export interface TerrainView {
  root: Group;
  /** The heightmap's chunks, which `zone-scenery.ts` streams by distance. */
  chunks: readonly TerrainChunkView[];
  /** Meshes the camera must not clip into. */
  collidables: Object3D[];
  queries: TerrainQueries;
  /** The streams' and bogs' surface material, its clock and its wading rings (#242). */
  water: WaterSurface;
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

/** Nearest and farthest horizontal distance from the camp of a box (min x, y, z, max x, y, z). */
export function radialSpan(box: ArrayLike<number>): { lo: number; hi: number } {
  const x0 = box[0]!;
  const z0 = box[2]!;
  const x1 = box[3]!;
  const z1 = box[5]!;
  const nx = Math.max(x0, Math.min(0, x1));
  const nz = Math.max(z0, Math.min(0, z1));
  const fx = Math.max(Math.abs(x0), Math.abs(x1));
  const fz = Math.max(Math.abs(z0), Math.abs(z1));
  return { lo: Math.hypot(nx, nz), hi: Math.hypot(fx, fz) };
}

/**
 * Draws a generated world: the heightmap as chunked meshes whose colours blend between the
 * zones' palettes (rock on steep ground, dark wet earth by water), water surfaces for streams
 * and bogs (#242: rippling along the current, reflecting the sky), and the deadfall logs. Presentation only: every shape comes from `WorldData`, the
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
  const water = createWaterSurface(renderer);
  disposables.push(groundMat, water);
  const chunks: TerrainChunkView[] = [];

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
    const view: TerrainChunkView = { meshes: [ground], ...radialSpan(b) };
    chunks.push(view);
    if (chunk.water) {
      const wgeo = geometry(chunk.water);
      wgeo.setAttribute('waterDepth', new BufferAttribute(chunk.water.depth, 1));
      wgeo.setAttribute('waterFlow', new BufferAttribute(chunk.water.flow, 2));
      wgeo.setAttribute('waterShore', new BufferAttribute(chunk.water.shore, 1));
      const surface = new Mesh(wgeo, water.material);
      surface.name = 'water';
      surface.renderOrder = 1;
      root.add(surface);
      disposables.push(wgeo);
      view.meshes.push(surface);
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
    world.logs.forEach((log, i) => {
      // Same orientation as the sim's capsule (`logCollider`): the cylinder's Y axis along
      // (cos pitch·cos yaw, sin pitch, cos pitch·sin yaw), a turn of 90° − pitch about
      // (sin yaw, 0, −cos yaw).
      const half = (Math.PI / 2 - log.pitch) / 2;
      const sh = Math.sin(half);
      q.set(Math.sin(log.yaw) * sh, 0, -Math.cos(log.yaw) * sh, Math.cos(half));
      m.compose(p.set(log.x, log.y, log.z), q, s.set(log.radius, log.length, log.radius));
      logs.setMatrixAt(i, m);
    });
    logs.computeBoundingSphere();
    root.add(logs);
    collidables.push(logs);
  }

  return {
    root,
    chunks,
    collidables,
    queries,
    water,
    heightAt: (x, z) => queries.heightAt(x, z),
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
