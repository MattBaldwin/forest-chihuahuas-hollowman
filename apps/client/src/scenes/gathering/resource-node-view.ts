import type { ResourceNodeDef } from '@fch/content';
import type { ResourceNodeSite } from '@fch/worldgen';
import {
  type BufferGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  type Material,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import type { FloraMaterials } from '../flora/materials';
import { buildNodeGeometry, nodeSurface } from './node-geometry';

/** Nodes further than this from the camera are not drawn (they are small; fog hides them). */
export const NODE_DRAW_DISTANCE = 140;
/** Refill the instance lists once the camera has moved this far. */
const REFRESH_DISTANCE = 8;

export interface ResourceNodeViewOptions {
  nodes: readonly ResourceNodeSite[];
  defs: readonly ResourceNodeDef[];
  /** The vegetation's bark, stone and card materials, so nodes sit in the same look. */
  materials: FloraMaterials;
  drawDistance?: number;
  shadows?: boolean;
}

export interface ResourceNodeView {
  readonly root: Group;
  /** Refill the instances near the camera, leaving out spent nodes (cheap when nothing moved). */
  update(camera: { x: number; z: number }, depleted: ReadonlySet<number>): void;
  /** Nodes drawn after the last update (tests, the stats overlay). */
  readonly drawn: number;
  dispose(): void;
}

const Y = new Vector3(0, 1, 0);
const m4 = new Matrix4();
const q = new Quaternion();
const p = new Vector3();
const s = new Vector3();

/**
 * Resource nodes (#34), drawn from the same world data the sim gathers from: one instanced
 * mesh per node kind, filled with the nodes near the camera that are not spent. A spent node
 * disappears when the authority says so (`RESOURCE_NODES_CHANGED`) and comes back when it grows
 * back.
 */
export function createResourceNodeView(opts: ResourceNodeViewOptions): ResourceNodeView {
  const root = new Group();
  root.name = 'resource-nodes';
  const reach = opts.drawDistance ?? NODE_DRAW_DISTANCE;
  const kinds = opts.defs.filter((d) => opts.nodes.some((n) => n.node === d.id));
  const kindIndex = new Map(kinds.map((d, i) => [d.id as string, i]));
  // Rust and paint: a little metal under the grime, but still rough (no mirror shine at night).
  const metal = new MeshStandardMaterial({
    name: 'node-metal',
    vertexColors: true,
    map: opts.materials.stone.map,
    normalMap: opts.materials.stone.normalMap,
    roughness: 0.72,
    metalness: 0.45,
  });
  const pairs: Record<string, Material[]> = {
    WOOD: opts.materials.woody,
    STONE: opts.materials.rocky,
    METAL: [metal, opts.materials.cards],
  };
  const geometries: BufferGeometry[] = [];
  const counts = kinds.map((d) => opts.nodes.filter((n) => n.node === d.id).length);
  const meshes = kinds.map((def, k) => {
    const geometry = buildNodeGeometry(def);
    geometries.push(geometry);
    const mesh = new InstancedMesh(geometry, pairs[nodeSurface(def.form)]!, counts[k]!);
    mesh.name = `resource-node:${def.id}`;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false; // instances span the draw distance; the list is culled by range
    mesh.receiveShadow = true;
    mesh.castShadow = (opts.shadows ?? true) && def.form !== 'FIBER_PATCH';
    root.add(mesh);
    return mesh;
  });

  let last: { x: number; z: number } | null = null;
  let lastDepleted: ReadonlySet<number> | null = null;
  let drawn = 0;

  return {
    root,
    get drawn() {
      return drawn;
    },
    update(camera, depleted) {
      if (
        depleted === lastDepleted &&
        last &&
        Math.hypot(camera.x - last.x, camera.z - last.z) < REFRESH_DISTANCE
      ) {
        return;
      }
      last = { x: camera.x, z: camera.z };
      lastDepleted = depleted;
      for (const m of meshes) m.count = 0;
      const r2 = reach * reach;
      for (const n of opts.nodes) {
        if (depleted.has(n.id)) continue;
        const dx = n.x - camera.x;
        const dz = n.z - camera.z;
        if (dx * dx + dz * dz > r2) continue;
        const k = kindIndex.get(n.node);
        if (k === undefined) continue;
        const mesh = meshes[k]!;
        q.setFromAxisAngle(Y, n.yaw);
        m4.compose(p.set(n.x, n.y, n.z), q, s.setScalar(n.size));
        mesh.setMatrixAt(mesh.count++, m4);
      }
      drawn = 0;
      for (const m of meshes) {
        m.instanceMatrix.needsUpdate = true;
        drawn += m.count;
      }
    },
    dispose() {
      for (const g of geometries) g.dispose();
      metal.dispose();
      for (const m of meshes) m.dispose();
      root.clear();
    },
  };
}
