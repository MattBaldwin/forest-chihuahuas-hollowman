import type { ResourceNodeDef } from '@fch/content';
import type { ResourceNodeSite } from '@fch/worldgen';
import {
  type BufferGeometry,
  Group,
  InstancedMesh,
  type Material,
  Matrix4,
  type MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import type { FloraMaterials } from '../flora/materials';
import { cellOf, createCellInstances } from './cell-instances';
import { drawnShape, type DrawnShape } from './drawn-shape';
import { buildNodeGeometry, nodeSurface } from './node-geometry';

/** Nodes further than this from the camera are not drawn (they are small; fog hides them). */
export const NODE_DRAW_DISTANCE = 140;
/** Refill the instance lists once the camera has moved this far. */
const REFRESH_DISTANCE = 8;
/** Albedo tint of node surfaces over the scenery's (1 = the same). */
const NODE_LIFT = 1.35;

export interface ResourceNodeViewOptions {
  nodes: readonly ResourceNodeSite[];
  defs: readonly ResourceNodeDef[];
  /** The vegetation's bark, stone and card materials, so nodes sit in the same look. */
  materials: FloraMaterials;
  drawDistance?: number;
  shadows?: boolean;
  /** How much higher than the simulation's ground the drawn one lies at a point (#315). */
  lift?: (x: number, z: number) => number;
  /** Thin things drawn thick enough to hold from a distance (#315). */
  stout?: boolean;
}

export interface ResourceNodeView {
  readonly root: Group;
  /** Refill the instances near the camera, leaving out spent nodes (cheap when nothing moved). */
  update(camera: { x: number; z: number }, depleted: ReadonlySet<number>): void;
  /** Nodes drawn after the last update (tests, the stats overlay). */
  readonly drawn: number;
  /** The drawn outline of node kind `nodeId`, one unit across (#296 round 3: the tag). */
  shapeOf(nodeId: string): DrawnShape | undefined;
  dispose(): void;
}

const Y = new Vector3(0, 1, 0);
const m4 = new Matrix4();
const q = new Quaternion();
const p = new Vector3();
const s = new Vector3();

/**
 * Resource nodes (#34), drawn from the same world data the sim gathers from: one instanced
 * mesh per node kind and map cell (#433: culled where unseen), filled with the nodes near the
 * camera that are not spent. A spent node
 * disappears when the authority says so (`RESOURCE_NODES_CHANGED`) and comes back when it grows
 * back.
 */
export function createResourceNodeView(opts: ResourceNodeViewOptions): ResourceNodeView {
  const root = new Group();
  root.name = 'resource-nodes';
  const reach = opts.drawDistance ?? NODE_DRAW_DISTANCE;
  const kinds = opts.defs.filter((d) => opts.nodes.some((n) => n.node === d.id));
  const kindIndex = new Map(kinds.map((d, i) => [d.id as string, i]));
  // Nodes are what a player is looking for, so they sit a little brighter than the scenery
  // around them. Own instances of the vegetation's materials: same textures and the same
  // shader parameters (so the same compiled programs), only the albedo tint differs.
  const lifted = (m: MeshStandardMaterial, name: string, lift: number) => {
    const c = m.clone();
    c.name = name;
    c.color.setScalar(lift);
    return c;
  };
  const bark = lifted(opts.materials.bark, 'node-bark', NODE_LIFT);
  const stone = lifted(opts.materials.stone, 'node-stone', NODE_LIFT);
  // Damp from the litter: a soft sheen where the flashlight falls, so a heap reads at night
  // (#212). Still rough enough that nothing glints like a pickup or glows.
  stone.roughness = 0.66;
  // Rust and paint: a little metal under the grime, but still rough (no mirror shine at night).
  const metal = lifted(opts.materials.stone, 'node-metal', NODE_LIFT);
  metal.roughness = 0.7;
  metal.metalness = 0.3;
  // Reed blades, twigs and the leaves caught on a node.
  const cards = lifted(opts.materials.cards, 'node-cards', NODE_LIFT);
  const owned = [bark, stone, metal, cards];
  const pairs: Record<string, Material[]> = {
    WOOD: [bark, cards],
    STONE: [stone, cards],
    METAL: [metal, cards],
  };
  const geometries: BufferGeometry[] = [];
  const shapes = new Map<string, DrawnShape>();
  const counts = kinds.map((d) => opts.nodes.filter((n) => n.node === d.id).length);
  const meshes = kinds.map((def, k) => {
    const geometry = buildNodeGeometry(def, opts.stout);
    geometries.push(geometry);
    shapes.set(def.id, drawnShape(geometry));
    const mesh = new InstancedMesh(geometry, pairs[nodeSurface(def.form)]!, counts[k]!);
    mesh.name = `resource-node:${def.id}`;
    mesh.count = 0;
    mesh.receiveShadow = true;
    mesh.castShadow = (opts.shadows ?? true) && def.form !== 'FIBER_PATCH';
    root.add(mesh);
    return mesh;
  });
  // Drawn by map cell (#433): each kind's nodes in a cell are one group that three culls against
  // the view and the shadow camera. The kinds' meshes above stay as templates, never drawn.
  const perCell = new Map<string, number>();
  for (const n of opts.nodes) {
    const k = kindIndex.get(n.node);
    if (k === undefined) continue;
    const key = `${k}:${cellOf(n.x, n.z)}`;
    perCell.set(key, (perCell.get(key) ?? 0) + 1);
  }
  const groups = createCellInstances(root, meshes, (k, cell) => perCell.get(`${k}:${cell}`) ?? 0);

  let last: { x: number; z: number } | null = null;
  let lastDepleted: ReadonlySet<number> | null = null;
  let drawn = 0;

  return {
    root,
    get drawn() {
      return drawn;
    },
    shapeOf: (nodeId) => shapes.get(nodeId),
    update(camera, depleted) {
      groups.shade();
      if (
        depleted === lastDepleted &&
        last &&
        Math.hypot(camera.x - last.x, camera.z - last.z) < REFRESH_DISTANCE
      ) {
        return;
      }
      last = { x: camera.x, z: camera.z };
      lastDepleted = depleted;
      groups.begin();
      const r2 = reach * reach;
      for (const n of opts.nodes) {
        if (depleted.has(n.id)) continue;
        const dx = n.x - camera.x;
        const dz = n.z - camera.z;
        if (dx * dx + dz * dz > r2) continue;
        const k = kindIndex.get(n.node);
        if (k === undefined) continue;
        q.setFromAxisAngle(Y, n.yaw);
        m4.compose(p.set(n.x, n.y + (opts.lift?.(n.x, n.z) ?? 0), n.z), q, s.setScalar(n.size));
        groups.add(k, n.x, n.z, m4);
      }
      drawn = groups.commit();
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of owned) m.dispose();
      groups.dispose();
      for (const m of meshes) m.dispose();
      root.clear();
    },
  };
}
