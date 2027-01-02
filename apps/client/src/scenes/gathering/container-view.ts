import type { ContainerDef, ContainerForm } from '@fch/content';
import type { ContainerSite } from '@fch/sim/loot-sites';
import {
  type BufferGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  type MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import type { FloraMaterials } from '../flora/materials';
import { cellOf, createCellInstances } from './cell-instances';
import { drawnShape, type DrawnShape } from './drawn-shape';
import {
  buildContainerGeometry,
  containerSurface,
  type ContainerSurface,
} from './container-geometry';

/** Containers further than this from the camera are not drawn. */
export const CONTAINER_DRAW_DISTANCE = 140;
/** Refill the instance lists once the camera has moved this far. */
const REFRESH_DISTANCE = 8;

export interface ContainerViewOptions {
  sites: readonly ContainerSite[];
  defs: readonly ContainerDef[];
  /** The vegetation's materials, so containers sit in the same look and share its programs. */
  materials: FloraMaterials;
  drawDistance?: number;
  shadows?: boolean;
  /** How much higher than the simulation's ground the drawn one lies at a point (#315). */
  lift?: (x: number, z: number) => number;
}

export interface ContainerView {
  readonly root: Group;
  /**
   * Draw the containers near `camera`: only ids below `count` (the game's, #37), each closed or
   * searched. Cheap when nothing moved.
   */
  update(camera: { x: number; z: number }, searched: ReadonlySet<number>, count: number): void;
  /** Containers drawn after the last update (tests, the stats overlay). */
  readonly drawn: number;
  /** The drawn outline of a closed container of `form` (#296 round 3: the tag). */
  shapeOf(form: string): DrawnShape | undefined;
  dispose(): void;
}

const Y = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);
const m4 = new Matrix4();
const q = new Quaternion();
const p = new Vector3();

/**
 * Lootable containers at points of interest (#37), drawn from the same world data the sim
 * derives them from: one instanced mesh per form, state and map cell (#433: culled where unseen). A container shows searched (lid
 * off, flap open) once the authority says so (`CONTAINERS_CHANGED`).
 */
export function createContainerView(opts: ContainerViewOptions): ContainerView {
  const root = new Group();
  root.name = 'containers';
  const reach = opts.drawDistance ?? CONTAINER_DRAW_DISTANCE;
  const formOf = new Map(opts.defs.map((d) => [d.id as string, d.form]));
  // Own instances of the vegetation's materials: same textures and shader parameters (so the
  // same compiled programs as the resource nodes' lifted copies); only tint and roughness differ.
  const own = (m: MeshStandardMaterial, name: string, lift: number, roughness?: number) => {
    const c = m.clone();
    c.name = name;
    c.color.setScalar(lift);
    if (roughness !== undefined) c.roughness = roughness;
    return c;
  };
  const materials: Record<ContainerSurface, MeshStandardMaterial> = {
    WOOD: own(opts.materials.bark, 'container-wood', 1.35),
    // Moulded plastic and canvas sample one light, neutral patch of the stone maps (about 0.49
    // linear; see `SMOOTH` in container-geometry.ts): lifted back to their painted colours.
    PAINTED: own(opts.materials.stone, 'container-painted', 2.0, 0.45),
    CANVAS: own(opts.materials.stone, 'container-canvas', 1.9, 0.9),
  };
  const forms = [...new Set(opts.sites.map((s) => formOf.get(s.container)))].filter(
    (f): f is ContainerForm => f !== undefined,
  );
  const geometries: BufferGeometry[] = [];
  const shapes = new Map<string, DrawnShape>();
  /** Meshes by `${form}:${searched}`. */
  const meshes = new Map<string, InstancedMesh>();
  for (const form of forms) {
    const count = opts.sites.filter((s) => formOf.get(s.container) === form).length;
    for (const searched of [false, true]) {
      const geometry = buildContainerGeometry(form, searched);
      geometries.push(geometry);
      if (!searched) shapes.set(form, drawnShape(geometry));
      const material = materials[containerSurface(form)];
      const mesh = new InstancedMesh(geometry, [material, material], count);
      mesh.name = `container:${form}${searched ? ':searched' : ''}`;
      mesh.count = 0;
      mesh.receiveShadow = true;
      mesh.castShadow = opts.shadows ?? true;
      root.add(mesh);
      meshes.set(`${form}:${searched}`, mesh);
    }
  }

  // Drawn by map cell (#433): each form's containers in a cell are one group that three culls
  // against the view and the shadow camera. The meshes above stay as templates, never drawn.
  const keys = [...meshes.keys()];
  const kindOf = new Map(keys.map((k, i) => [k, i]));
  const perCell = new Map<string, number>();
  for (const site of opts.sites) {
    const form = formOf.get(site.container);
    if (form === undefined) continue;
    // A site's group holds it closed or searched: room for it in both.
    for (const searched of [false, true]) {
      const key = `${kindOf.get(`${form}:${searched}`)}:${cellOf(site.x, site.z)}`;
      perCell.set(key, (perCell.get(key) ?? 0) + 1);
    }
  }
  const groups = createCellInstances(
    root,
    keys.map((k) => meshes.get(k)!),
    (k, cell) => perCell.get(`${k}:${cell}`) ?? 0,
  );

  let last: { x: number; z: number } | null = null;
  let lastSearched: ReadonlySet<number> | null = null;
  let lastCount = -1;
  let drawn = 0;

  return {
    root,
    get drawn() {
      return drawn;
    },
    shapeOf: (form) => shapes.get(form),
    update(camera, searched, count) {
      groups.shade();
      if (
        searched === lastSearched &&
        count === lastCount &&
        last &&
        Math.hypot(camera.x - last.x, camera.z - last.z) < REFRESH_DISTANCE
      ) {
        return;
      }
      last = { x: camera.x, z: camera.z };
      lastSearched = searched;
      lastCount = count;
      groups.begin();
      const r2 = reach * reach;
      for (const s of opts.sites) {
        if (s.id >= count) continue;
        const dx = s.x - camera.x;
        const dz = s.z - camera.z;
        if (dx * dx + dz * dz > r2) continue;
        const kind = kindOf.get(`${formOf.get(s.container)}:${searched.has(s.id)}`);
        if (kind === undefined) continue;
        q.setFromAxisAngle(Y, s.yaw);
        m4.compose(p.set(s.x, s.y + (opts.lift?.(s.x, s.z) ?? 0), s.z), q, ONE);
        groups.add(kind, s.x, s.z, m4);
      }
      drawn = groups.commit();
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of Object.values(materials)) m.dispose();
      groups.dispose();
      for (const m of meshes.values()) m.dispose();
      root.clear();
    },
  };
}
