import type { GroundCoverDef, TreeSpeciesDef } from '@fch/content';
import type { CoverSet, TreeSet } from '@fch/worldgen';
import {
  type BufferGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  type Material,
  type MeshStandardMaterial,
  Matrix4,
  Quaternion,
  type Texture,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { bakeImpostor, impostorGeometry, impostorMaterial } from './impostor';
import { createFloraMaterials, type FloraMaterials } from './materials';
import { buildCoverGeometry } from './prop-geometry';
import { buildTreeGeometry } from './tree-geometry';

/** Grid cell for finding what is near the camera, in metres. */
const CELL = 32;
/** Rebuild the visible instance lists after the camera moves this far. */
const REFRESH_DISTANCE = 4;

/**
 * Where each tree detail level ends, as a fraction of the draw distance (the rest, to the draw
 * distance, is the billboard). Near trees get full detail and shadows.
 */
export const TREE_LOD_FRACTIONS = { near: 0.22, mid: 0.6 } as const;
/** Undergrowth is only drawn this close (fog hides it beyond); rocks to the draw distance. */
export const FOLIAGE_DISTANCE = 70;

interface Columns {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  yaw: Float32Array;
  scale: Float32Array;
  kind: Uint8Array;
}

/** Items bucketed by grid cell, for "what is within r of the camera?". */
class Buckets {
  private readonly cells = new Map<number, number[]>();
  private readonly c: Columns;
  constructor(c: Columns) {
    this.c = c;
    for (let i = 0; i < c.x.length; i++) {
      const key = this.key(Math.floor(c.x[i]! / CELL), Math.floor(c.z[i]! / CELL));
      let list = this.cells.get(key);
      if (!list) this.cells.set(key, (list = []));
      list.push(i);
    }
  }
  private key(cx: number, cz: number) {
    return (cz + 4096) * 8192 + cx + 4096;
  }
  forEachNear(x: number, z: number, r: number, fn: (i: number, d2: number) => void) {
    const c = this.c;
    const r2 = r * r;
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
      for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
        for (const i of this.cells.get(this.key(cx, cz)) ?? []) {
          const dx = c.x[i]! - x;
          const dz = c.z[i]! - z;
          const d2 = dx * dx + dz * dz;
          if (d2 <= r2) fn(i, d2);
        }
      }
    }
  }
}

/** One instanced mesh per kind and detail level, refilled from the camera's surroundings. */
class LodLayer {
  readonly meshes: InstancedMesh[];
  constructor(
    geometries: readonly BufferGeometry[],
    materials: readonly (Material | Material[])[],
    capacity: readonly number[],
    name: string,
  ) {
    this.meshes = geometries.map((g, k) => {
      const m = new InstancedMesh(g, materials[k]!, Math.max(1, capacity[k]!));
      m.name = name;
      m.count = 0;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      return m;
    });
  }
}

const m4 = new Matrix4();
const q = new Quaternion();
const p = new Vector3();
const s = new Vector3();
const Y = new Vector3(0, 1, 0);

function place(mesh: InstancedMesh, c: Columns, i: number) {
  q.setFromAxisAngle(Y, c.yaw[i]!);
  m4.compose(p.set(c.x[i]!, c.y[i]!, c.z[i]!), q, s.setScalar(c.scale[i]!));
  mesh.setMatrixAt(mesh.count++, m4);
}

export interface VegetationView {
  root: Group;
  /** The textured bark, stone and card materials (shared with the sites view). */
  readonly materials: FloraMaterials;
  /** Refill the instance lists around the camera (cheap when it has barely moved). */
  update(camera: { x: number; z: number }, force?: boolean): void;
  /** Triangles per tree model by species and level, for the budget check. */
  readonly triangles: Record<string, [number, number]>;
  /** The far trees' baked billboards (one per species; none without a renderer). */
  readonly impostorTextures: readonly Texture[];
  /**
   * Bake the far trees' billboards again. Their textures are render targets, which a WebGL
   * context restore leaves empty (#177). Call it once the bark and card textures have their
   * pixels back (`restoreTextures`), since the bake draws with them.
   */
  rebakeImpostors(): void;
  dispose(): void;
}

export interface VegetationOptions {
  trees: TreeSet;
  cover: CoverSet;
  species: readonly TreeSpeciesDef[];
  groundCover: readonly GroundCoverDef[];
  drawDistance: number;
  /** For baking billboards; without one, far trees use the mid detail level. */
  renderer?: WebGLRenderer;
  shadows?: boolean;
}

/**
 * Draws every tree and piece of ground cover in a world with instancing and distance-based
 * detail: full-detail trees near the camera (shadow casters), simpler ones further out, and
 * baked billboards to the draw distance; undergrowth near the camera only. Models come from the
 * species and ground-cover content (`tree-geometry.ts`, `prop-geometry.ts`).
 */
export function createVegetationView(opts: VegetationOptions): VegetationView {
  const steps = vegetationSteps(opts);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * The same, built in steps with `pause()` awaited between them (after the models, every few
 * billboard bakes, before the ground cover), so the game's load never blocks the main thread
 * for long (#161).
 */
export async function createVegetationViewInSteps(
  opts: VegetationOptions,
  pause: () => Promise<void>,
): Promise<VegetationView> {
  const steps = vegetationSteps(opts);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    await pause();
  }
}

/** Billboards baked between pauses: each bake is a small render (a few ms on a GPU). */
const BAKES_PER_STEP = 3;

/** Builds the view, yielding where a caller may pause. */
function* vegetationSteps(opts: VegetationOptions): Generator<void, VegetationView> {
  const root = new Group();
  root.name = 'vegetation';
  const disposables: { dispose(): void }[] = [];
  const { trees, cover, drawDistance } = opts;

  // --- trees
  const species = trees.species.map((id) => {
    const def = opts.species.find((d) => d.id === id);
    if (!def) throw new Error(`No tree species ${id} in content`);
    return def;
  });
  const treeCols: Columns = {
    x: trees.x,
    y: trees.y,
    z: trees.z,
    yaw: trees.yaw,
    scale: trees.height,
    kind: trees.speciesIndex,
  };
  const perSpecies = species.map((_, k) => trees.speciesIndex.filter((v) => v === k).length);
  const materials = createFloraMaterials(opts.renderer);
  disposables.push(materials);
  const material = materials.woody;
  const triangles: Record<string, [number, number]> = {};
  const lod0 = species.map((d) => buildTreeGeometry(d, 0));
  const lod1 = species.map((d) => buildTreeGeometry(d, 1));
  species.forEach((d, k) => {
    triangles[d.id] = [lod0[k]!.index!.count / 3, lod1[k]!.index!.count / 3];
  });
  yield;
  const far: { geometry: BufferGeometry; material: Material | Material[] }[] = [];
  // Each billboard's material and the model it was baked from, so it can be baked again.
  const impostors: { material: MeshStandardMaterial; model: BufferGeometry }[] = [];
  for (let k = 0; k < species.length; k++) {
    if (!opts.renderer) {
      far.push({ geometry: lod1[k]!, material });
      continue;
    }
    if (k > 0 && k % BAKES_PER_STEP === 0) yield;
    const baked = bakeImpostor(opts.renderer, lod0[k]!, materials);
    const mat = impostorMaterial(baked.texture);
    disposables.push(mat);
    impostors.push({ material: mat, model: lod0[k]! });
    far.push({ geometry: impostorGeometry(baked.halfWidth), material: mat });
  }
  disposables.push(...lod0, ...lod1, ...far.map((f) => f.geometry));
  const near = new LodLayer(
    lod0,
    species.map(() => material),
    perSpecies,
    'trees-near',
  );
  const mid = new LodLayer(
    lod1,
    species.map(() => material),
    perSpecies,
    'trees-mid',
  );
  const distant = new LodLayer(
    far.map((f) => f.geometry),
    far.map((f) => f.material),
    perSpecies,
    'trees-far',
  );
  for (const m of near.meshes) {
    m.castShadow = opts.shadows ?? true;
    m.receiveShadow = true;
  }
  for (const m of mid.meshes) m.receiveShadow = true;
  root.add(...near.meshes, ...mid.meshes, ...distant.meshes);
  const treeBuckets = new Buckets(treeCols);

  yield;
  // --- ground cover
  const coverDefs = cover.kinds.map((id) => {
    const def = opts.groundCover.find((d) => d.id === id);
    if (!def) throw new Error(`No ground cover ${id} in content`);
    return def;
  });
  const coverCols: Columns = {
    x: cover.x,
    y: cover.y,
    z: cover.z,
    yaw: cover.yaw,
    scale: cover.size,
    kind: cover.kind,
  };
  const coverGeo = coverDefs.map((d) => buildCoverGeometry(d));
  disposables.push(...coverGeo);
  const coverLayer = new LodLayer(
    coverGeo,
    coverDefs.map((d) =>
      d.form === 'STONE' || d.form === 'BOULDER' || d.form === 'LEAF_PILE'
        ? materials.rocky
        : materials.woody,
    ),
    coverDefs.map((_, k) => cover.kind.filter((v) => v === k).length),
    'ground-cover',
  );
  coverDefs.forEach((d, k) => {
    const m = coverLayer.meshes[k]!;
    m.receiveShadow = true;
    m.castShadow = d.class === 'ROCK' && (opts.shadows ?? true);
  });
  root.add(...coverLayer.meshes);
  const coverBuckets = new Buckets(coverCols);
  const coverReach = coverDefs.map((d) =>
    d.class === 'ROCK' ? drawDistance : Math.min(FOLIAGE_DISTANCE, drawDistance),
  );

  let last: { x: number; z: number } | null = null;
  const nearD = drawDistance * TREE_LOD_FRACTIONS.near;
  const midD = drawDistance * TREE_LOD_FRACTIONS.mid;
  const update = (cam: { x: number; z: number }, force = false) => {
    if (!force && last && Math.hypot(cam.x - last.x, cam.z - last.z) < REFRESH_DISTANCE) return;
    last = { x: cam.x, z: cam.z };
    for (const layer of [near, mid, distant, coverLayer]) for (const m of layer.meshes) m.count = 0;
    treeBuckets.forEachNear(cam.x, cam.z, drawDistance, (i, d2) => {
      const k = treeCols.kind[i]!;
      const layer = d2 < nearD * nearD ? near : d2 < midD * midD ? mid : distant;
      place(layer.meshes[k]!, treeCols, i);
    });
    coverBuckets.forEachNear(cam.x, cam.z, drawDistance, (i, d2) => {
      const k = coverCols.kind[i]!;
      const reach = coverReach[k]!;
      if (d2 <= reach * reach) place(coverLayer.meshes[k]!, coverCols, i);
    });
    for (const layer of [near, mid, distant, coverLayer]) {
      for (const m of layer.meshes) {
        // Upload only the part in use.
        m.instanceMatrix.clearUpdateRanges();
        m.instanceMatrix.addUpdateRange(0, m.count * 16);
        m.instanceMatrix.needsUpdate = true;
      }
    }
  };

  const renderer = opts.renderer;
  return {
    root,
    materials,
    update,
    triangles,
    get impostorTextures() {
      return impostors.map((i) => i.material.map!);
    },
    rebakeImpostors() {
      if (!renderer) return;
      for (const impostor of impostors) {
        const old = impostor.material.map;
        impostor.material.map = bakeImpostor(renderer, impostor.model, materials).texture;
        old?.dispose();
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
      for (const i of impostors) i.material.map?.dispose();
      for (const layer of [near, mid, distant, coverLayer])
        for (const m of layer.meshes) m.dispose();
    },
  };
}
