import { GROUND_ORDER } from '../engine/contact-shadows';
import type { ZoneDef } from '@fch/content';
import { sampleTerrainMesh, TerrainQueries, type WorldData } from '@fch/worldgen';
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Sphere,
  Vector3,
  type WebGLRenderer,
} from 'three';
import type { PbrMaps } from '../engine/lighting/campfire-maps';
import { createDeadfallView } from './deadfall/deadfall-view';
import { createGroundMaterial } from './flora/materials';
import { createForestFloor } from './forest/forest-materials';
import type { ForestMaps } from './forest/forest-maps';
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
  heightAt(x: number, z: number): number;
  /**
   * The height of the ground as drawn. `heightAt` smooths across each 4 m cell, while the mesh is
   * flat triangles, so on hills they differ by up to half a metre: feet stand on this one (#262).
   */
  surfaceAt(x: number, z: number): number;
  /** Keep camera-dependent detail (the deadfall's near and far models) around the eye. */
  update(eye: { x: number; z: number }): void;
  /** Give the deadfall the scanned bark set once it has loaded (`acquireCampfireMaps`). */
  useBark(maps: PbrMaps): void;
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
 * and bogs, and the deadfall logs. Presentation only: every shape comes from `WorldData`, the
 * same data the sim collides with.
 *
 * `mesh` is the terrain's mesh data, built off the main thread by the world worker in the game
 * (#161); without it, it is built here (tests, tools). `floor` is the scanned forest
 * floor (#259); without it the ground wears the procedural leaf litter.
 * `simpleFloor` draws those scans the cheap way (the Low preset).
 */
export function createTerrainView(
  world: WorldData,
  zones: readonly ZoneDef[],
  renderer?: WebGLRenderer,
  mesh: TerrainMeshData = buildTerrainMeshData(world, zones),
  floor?: ForestMaps,
  simpleFloor = false,
): TerrainView {
  const root = new Group();
  root.name = 'terrain';
  const collidables: Object3D[] = [];
  const disposables: { dispose(): void }[] = [];
  const queries = new TerrainQueries(world);
  const groundMat = floor ? createForestFloor(floor, simpleFloor) : createGroundMaterial(renderer);
  const waterMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.12,
    metalness: 0.2,
    transparent: true,
    opacity: 0.86,
  });
  disposables.push(groundMat, waterMat);
  const chunks: TerrainChunkView[] = [];

  for (const chunk of mesh.chunks) {
    const geo = geometry(chunk);
    geo.setAttribute('uv', new BufferAttribute(chunk.uv, 2));
    if (floor) geo.setAttribute('splat', new BufferAttribute(chunk.splat, 4, true));
    const b = chunk.box;
    geo.boundingBox = new Box3(new Vector3(b[0], b[1], b[2]), new Vector3(b[3], b[4], b[5]));
    const ground = new Mesh(geo, groundMat);
    ground.name = 'terrain-chunk';
    // The ground costs the most per pixel, so it goes last, under everything standing on it.
    ground.renderOrder = GROUND_ORDER;
    root.add(ground);
    collidables.push(ground);
    disposables.push(geo);
    const view: TerrainChunkView = { meshes: [ground], ...radialSpan(b) };
    chunks.push(view);
    if (chunk.water) {
      const wgeo = geometry(chunk.water);
      const water = new Mesh(wgeo, waterMat);
      water.name = 'water';
      water.renderOrder = 1;
      root.add(water);
      disposables.push(wgeo);
      view.meshes.push(water);
    }
  }

  // Deadfall (#247): instanced log models, detailed near the camera.
  const deadfall = world.logs.length
    ? createDeadfallView(world.logs, floor?.moss.map ?? null)
    : null;
  if (deadfall) {
    disposables.push(deadfall);
    root.add(deadfall.root);
    collidables.push(...deadfall.meshes);
  }

  return {
    root,
    chunks,
    collidables,
    queries,
    heightAt: (x, z) => queries.heightAt(x, z),
    surfaceAt: (x, z) => sampleTerrainMesh(world.heightmap, x, z),
    update(eye) {
      deadfall?.update(eye);
    },
    useBark(maps) {
      deadfall?.useBark(maps);
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
