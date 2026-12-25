import type { GroundCoverDef, TreeSpeciesDef } from '@fch/content';
import {
  CARPET_CELL,
  type Carpet,
  type CarpetPlants,
  type CoverSet,
  type TreeSet,
} from '@fch/worldgen';
import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  type MeshBasicMaterial,
  type MeshLambertMaterial,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  type Texture,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { contactBlobMaterial } from '../../engine/contact-shadows';
import { bakeImpostor, impostorGeometry, impostorMaterial } from './impostor';
import { createFloraMaterials, type FloraMaterials } from './materials';
import { buildCoverGeometry } from './prop-geometry';
import { atlasOf, buildForestTree, buildShadowTree } from '../forest/tree-models';
import {
  buildFarUndergrowth,
  buildUndergrowth,
  isUndergrowth,
  showsFar,
} from '../forest/undergrowth-models';
import { createForestMaterials } from '../forest/forest-materials';
import type { ForestMaps } from '../forest/forest-maps';

/** Grid cell for finding what is near the camera, in metres. */
const CELL = 32;
/** Rebuild the visible instance lists after the camera moves this far. */
const REFRESH_DISTANCE = 3;
/** ... or turns this far (radians). The view wedge is padded by more than this. */
const REFRESH_TURN = 0.12;
const WEDGE_PAD = 0.2;
/** Metres outside the wedge that are still drawn: a crown's reach, and what is beside the camera. */
const WEDGE_MARGIN = 7;
/** Carpet plants shrink away over the last part of their reach instead of popping. */
const CARPET_FADE = 0.3;
/**
 * The carpet carried on beyond its full reach (agent's choice): from and to what multiple of that
 * reach, how many plants one stands for, and how much larger it is drawn.
 */
const FAR_CARPET = { from: 0.6, reach: 2.8, stride: 3, grow: 1.6 } as const;
/** Carpet cells grown per frame while walking. */
const CELLS_PER_UPDATE = 2;

/**
 * Where each tree detail level ends, as a fraction of the draw distance (the rest, to the draw
 * distance, is the billboard). Near trees get full detail and shadows.
 */
export const TREE_LOD_FRACTIONS = { near: 0.16, mid: 0.5 } as const;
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
    name: string,
  ) {
    this.meshes = geometries.map((g, k) => {
      const m = new InstancedMesh(g, materials[k]!, 64);
      m.name = name;
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      return m;
    });
  }
  begin() {
    for (const m of this.meshes) m.count = 0;
  }
  end() {
    for (const m of this.meshes) {
      m.visible = m.count > 0;
      if (!m.visible) continue;
      // Upload only the part in use.
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, m.count * 16);
      m.instanceMatrix.needsUpdate = true;
    }
  }
}

const m4 = new Matrix4();
const q = new Quaternion();
const p = new Vector3();
const s = new Vector3();
const Y = new Vector3(0, 1, 0);

const lie = new Quaternion();

/** `along`: what the piece's own up is turned to (the ground's normal); upright without it. */
function put(
  mesh: InstancedMesh,
  x: number,
  y: number,
  z: number,
  yaw: number,
  scale: number,
  along?: Vector3,
) {
  if (mesh.count >= mesh.instanceMatrix.count) {
    // Out of room: twice the space (rare; the first fill happens behind the loading screen).
    const old = mesh.instanceMatrix;
    const array = new Float32Array(old.array.length * 2);
    array.set(old.array as Float32Array);
    mesh.instanceMatrix = new InstancedBufferAttribute(array, 16);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  }
  q.setFromAxisAngle(Y, yaw);
  if (along) q.premultiply(lie.setFromUnitVectors(Y, along));
  m4.compose(p.set(x, y, z), q, s.setScalar(scale));
  mesh.setMatrixAt(mesh.count++, m4);
}

/** At most this many trunks get a ground shade (the nearest). */
const FEET = 64;
const footPlane = () => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const slope = new Vector3();
const shadeColor = new Color();

/** The ground's normal over a disc of radius `r` (in `slope`, reused by the next call). */
function slopeAt(heightAt: (x: number, z: number) => number, x: number, z: number, r: number) {
  slope.set(
    heightAt(x - r, z) - heightAt(x + r, z),
    2 * r,
    heightAt(x, z - r) - heightAt(x, z + r),
  );
  return slope.normalize();
}

function layFeet(
  mesh: InstancedMesh,
  nearest: readonly { i: number; d2: number }[],
  t: TreeSet,
  heightAt: (x: number, z: number) => number,
) {
  const n = Math.min(FEET, nearest.length, mesh.instanceMatrix.count);
  for (let k = 0; k < n; k++) {
    const { i } = nearest[k]!;
    const x = t.x[i]!;
    const z = t.z[i]!;
    const r = t.radius[i]!;
    q.setFromUnitVectors(Y, slopeAt(heightAt, x, z, r));
    m4.compose(p.set(x, heightAt(x, z) + 0.03, z), q, s.setScalar(r * 9));
    mesh.setMatrixAt(k, m4);
    mesh.setColorAt(k, shadeColor.setScalar(0.62));
  }
  mesh.count = n;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/** What the camera sees, from above: its position, the way it faces and half its field of view. */
export interface ViewWedge {
  x: number;
  z: number;
  /** Direction faced on the ground plane (need not be unit length). */
  dirX?: number;
  dirZ?: number;
  /** Half the horizontal field of view in radians (π or absent = all round). */
  half?: number;
}

/** Whether a point (relative to the camera) is inside the padded wedge. */
function wedgeTest(v: ViewWedge): (dx: number, dz: number) => boolean {
  const len = Math.hypot(v.dirX ?? 0, v.dirZ ?? 0);
  const half = (v.half ?? Math.PI) + WEDGE_PAD;
  if (len < 1e-4 || half >= Math.PI / 2) return () => true;
  const fx = v.dirX! / len;
  const fz = v.dirZ! / len;
  const sin = Math.sin(half);
  const cos = Math.cos(half);
  // Inside both edge planes (each pushed out by the margin), and not behind the camera.
  return (dx, dz) => {
    const along = dx * fx + dz * fz;
    const side = Math.abs(dx * -fz + dz * fx);
    return along > -WEDGE_MARGIN && side * cos - along * sin < WEDGE_MARGIN;
  };
}

export interface VegetationView {
  root: Group;
  /** Site props (tents, vans, what people left). */
  readonly weathered: Material;
  /** The textured bark, stone and card materials (shared with the sites view). */
  readonly materials: FloraMaterials;
  /** Refill the instance lists around the camera (cheap when it has barely moved). */
  update(camera: ViewWedge, force?: boolean): void;
  /** Advance the wind (seconds since the last frame). */
  sway(dt: number, day?: number): void;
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
  /** Half-width of the shadow box: trees within it cast shadows wherever the camera looks. */
  shadowExtent?: number;
  /** The forest's foliage atlases and bark (without them, plain colours: tests). */
  maps?: ForestMaps;
  /** The ground's height, for the shade at the foot of each trunk (none without it). */
  heightAt?: (x: number, z: number) => number;
  /** The ground as drawn, which low drifts lie on (`TerrainView.surfaceAt`). */
  surfaceAt?: (x: number, z: number) => number;
  /** Whether a tree (by index) stands withered: the zones' vitality (`treeWithered`). */
  withered?: (tree: number) => boolean;
  /** The undergrowth carpet, and how far from the camera it is drawn. */
  carpet?: Carpet;
  carpetDistance?: number;
}

/**
 * Whether a tree has lost its leaves: the less alive its ring (`zone.vegetation.vitality`), the
 * more trees stand bare. A fixed roll per tree, so the forest thins tree by tree across a border.
 */
export function treeWithered(vitality: number, x: number, z: number): boolean {
  const chance = Math.min(1, Math.max(0, (0.62 - vitality) / 0.5));
  if (chance <= 0) return false;
  const h = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return h - Math.floor(h) < chance;
}

/**
 * Draws every tree and piece of ground cover in a world with instancing and distance-based
 * detail: full-detail trees near the camera (shadow casters), simpler ones further out, and
 * baked billboards to the draw distance; undergrowth near the camera only. Models come from the
 * species and ground-cover content (`forest/tree-models.ts`,
 * `forest/undergrowth-models.ts`, `prop-geometry.ts`).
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
  const materials = createFloraMaterials(opts.renderer, opts.maps?.litter);
  const forest = createForestMaterials(opts.maps ?? null);
  disposables.push(materials, forest);
  // A species stands in leaf, withered, or (across a border) both: one model variant each.
  const variants: { species: number; withered: boolean }[] = [];
  const variantOf = new Uint8Array(trees.x.length);
  const seen = new Map<string, number>();
  species.forEach((_, k) => {
    if (!opts.withered) {
      seen.set(`${k}/false`, variants.length);
      variants.push({ species: k, withered: false });
    }
  });
  for (let i = 0; i < trees.x.length; i++) {
    const k = trees.speciesIndex[i]!;
    const withered = species[k]!.kind !== 'SNAG' && (opts.withered?.(i) ?? false);
    const key = `${k}/${withered}`;
    let v = seen.get(key);
    if (v === undefined) {
      seen.set(key, (v = variants.length));
      variants.push({ species: k, withered });
    }
    variantOf[i] = v;
  }
  treeCols.kind = variantOf;
  const pairs = variants.map(({ species: k }) => {
    const d = species[k]!;
    return [forest.bark, d.kind === 'SNAG' ? materials.cards : forest.leaves[atlasOf(d)]];
  });
  const triangles: Record<string, [number, number]> = {};
  const lod0: BufferGeometry[] = [];
  const lod1: BufferGeometry[] = [];
  for (const v of variants) {
    const d = species[v.species]!;
    const near = buildForestTree(d, 0, v.withered);
    const mid = buildForestTree(d, 1, v.withered);
    lod0.push(near);
    lod1.push(mid);
    triangles[v.withered ? `${d.id}/withered` : d.id] = [
      near.index!.count / 3,
      mid.index!.count / 3,
    ];
    if (lod0.length % BAKES_PER_STEP === 0) yield;
  }
  yield;
  const far: { geometry: BufferGeometry; material: Material | Material[] }[] = [];
  // Each billboard's material and the model it was baked from, so it can be baked again.
  const impostors: {
    material: MeshLambertMaterial;
    model: BufferGeometry;
    maps: Parameters<typeof bakeImpostor>[2];
  }[] = [];
  for (let k = 0; k < variants.length; k++) {
    if (!opts.renderer) {
      far.push({ geometry: lod1[k]!, material: pairs[k]! });
      continue;
    }
    if (k > 0 && k % BAKES_PER_STEP === 0) yield;
    const [bark, cards] = pairs[k] as [MeshLambertMaterial, MeshLambertMaterial];
    const maps = { bark, cards };
    const baked = bakeImpostor(opts.renderer, lod0[k]!, maps);
    const mat = impostorMaterial(baked.texture);
    disposables.push(mat);
    impostors.push({ material: mat, model: lod0[k]!, maps });
    far.push({ geometry: impostorGeometry(baked.halfWidth, baked.top), material: mat });
  }
  disposables.push(...lod0, ...lod1, ...far.map((f) => f.geometry));
  const near = new LodLayer(lod0, pairs, 'trees-near');
  const mid = new LodLayer(lod1, pairs, 'trees-mid');
  const distant = new LodLayer(
    far.map((f) => f.geometry),
    far.map((f) => f.material),
    'trees-far',
  );
  // Shadows come from a solid stand-in (`buildShadowTree`), for every tree around the player: trees behind the
  // camera shade what is in front of it. These meshes draw nothing in the main pass.
  const shadows = opts.shadows ?? true;
  const castModels = variants.map((v, k) => {
    const d = species[v.species]!;
    // Bare trees are nearly all wood already.
    if (v.withered || d.kind === 'SNAG') return lod1[k]!;
    const g = buildShadowTree(d);
    disposables.push(g);
    return g;
  });
  const casters = new LodLayer(castModels, pairs, 'trees-shadow');
  const casterCount = new Map<InstancedMesh, number>();
  for (const m of casters.meshes) {
    m.castShadow = true;
    m.onBeforeShadow = () => void (m.count = casterCount.get(m) ?? 0);
    m.onBeforeRender = () => void (m.count = 0);
  }
  for (const m of [...near.meshes, ...mid.meshes]) m.receiveShadow = true;
  root.add(...near.meshes, ...mid.meshes, ...distant.meshes);
  // Nearest first: what a crown hides is then rejected by depth instead of shaded.
  [near, mid, distant].forEach((layer, i) => {
    for (const m of layer.meshes) m.renderOrder = i - 3;
  });
  if (shadows) root.add(...casters.meshes);
  const treeBuckets = new Buckets(treeCols);
  // Where a trunk meets the ground: a soft shade, laid along the slope, under every near tree.
  const heightAt = opts.heightAt;
  // Shade on the ground is below everything the occluder fade cuts: opting out keeps it on the
  // figures' contact-shadow program instead of compiling a second one (Low allows 40).
  const footShade = contactBlobMaterial();
  footShade.userData.occluderFade = false;
  const feet = heightAt ? new LodLayer([footPlane()], [footShade], 'tree-feet') : null;
  if (feet) {
    const m = feet.meshes[0]!;
    // The strength, as an instance colour like the characters' own blobs (one shader program).
    m.setColorAt(0, new Color());
    m.renderOrder = -1;
    root.add(m);
    disposables.push(m.geometry, m.material as Material, {
      dispose: () => (m.material as MeshBasicMaterial).map?.dispose(),
    });
  }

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
  const model = (d: GroundCoverDef) =>
    isUndergrowth(d.form) ? buildUndergrowth(d) : buildCoverGeometry(d);
  const pairFor = (d: GroundCoverDef) =>
    isUndergrowth(d.form)
      ? d.form === 'SAPLING'
        ? [forest.twig, forest.leaves.sapling]
        : [forest.stem, forest.leaves.undergrowth]
      : d.form === 'LEAF_PILE'
        ? materials.leafy
        : d.form === 'STONE' || d.form === 'BOULDER'
          ? materials.rocky
          : d.form === 'BRANCH'
            ? materials.woody
            : materials.brush;
  const coverGeo = coverDefs.map(model);
  disposables.push(...coverGeo);
  const coverLayer = new LodLayer(coverGeo, coverDefs.map(pairFor), 'ground-cover');
  coverDefs.forEach((d, k) => {
    const m = coverLayer.meshes[k]!;
    m.receiveShadow = true;
    m.castShadow = d.class === 'ROCK' && (opts.shadows ?? true);
  });
  root.add(...coverLayer.meshes);
  const surfaceAt = opts.surfaceAt;
  const lying = coverDefs.map((d) => d.form === 'LEAF_PILE');
  const coverBuckets = new Buckets(coverCols);
  const coverReach = coverDefs.map((d) =>
    d.class === 'ROCK' ? drawDistance : Math.min(FOLIAGE_DISTANCE, drawDistance),
  );

  // --- the carpet of small undergrowth, grown cell by cell around the camera
  const carpet = opts.carpet;
  const carpetReach = carpet ? (opts.carpetDistance ?? 36) : 0;
  const cells = new Map<string, CarpetPlants>();
  const carpetLayer = carpet
    ? new LodLayer(
        carpet.kinds.map((id) => {
          const def = opts.groundCover.find((d) => d.id === id)!;
          const g = model(def);
          disposables.push(g);
          return g;
        }),
        carpet.kinds.map((id) => pairFor(opts.groundCover.find((d) => d.id === id)!)),
        'carpet',
      )
    : null;
  const farKinds = (carpet?.kinds ?? []).map((id) => opts.groundCover.find((d) => d.id === id)!);
  const farCarpet = carpet
    ? new LodLayer(
        farKinds.map((d) => {
          const g = showsFar(d.form) ? buildFarUndergrowth(d) : new BufferGeometry();
          disposables.push(g);
          return g;
        }),
        farKinds.map(() => forest.leaves.undergrowth),
        'carpet-far',
      )
    : null;
  const farReach = carpetReach * FAR_CARPET.reach;
  if (carpetLayer && farCarpet) {
    for (const m of [...carpetLayer.meshes, ...farCarpet.meshes]) m.receiveShadow = true;
    root.add(...carpetLayer.meshes, ...farCarpet.meshes);
  }
  /** Grow missing cells, nearest first; returns whether any are still missing. */
  const growCells = (x: number, z: number, budget: number): boolean => {
    const r = Math.ceil(farReach / CARPET_CELL);
    const cx = Math.floor(x / CARPET_CELL);
    const cz = Math.floor(z / CARPET_CELL);
    for (let ring = 0; ring <= r; ring++)
      for (let dz = -ring; dz <= ring; dz++)
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const key = `${cx + dx}/${cz + dz}`;
          if (cells.has(key)) continue;
          if (budget-- <= 0) return true;
          cells.set(key, carpet!.cell(cx + dx, cz + dz));
        }
    // Forget cells well out of reach.
    if (cells.size > (2 * r + 5) ** 2)
      for (const key of [...cells.keys()]) {
        const [a, b] = key.split('/').map(Number) as [number, number];
        if (Math.max(Math.abs(a - cx), Math.abs(b - cz)) > r + 1) cells.delete(key);
      }
    return false;
  };

  let last: { x: number; z: number; yaw: number; half: number } | null = null;
  let growing = true;
  const nearest: { i: number; d2: number }[] = [];
  const nearD = drawDistance * TREE_LOD_FRACTIONS.near;
  const midD = drawDistance * TREE_LOD_FRACTIONS.mid;
  const shadowD = (opts.shadowExtent ?? 30) + 6;
  const layers = [
    near,
    mid,
    distant,
    coverLayer,
    casters,
    ...(carpetLayer ? [carpetLayer] : []),
    ...(farCarpet ? [farCarpet] : []),
    ...(feet ? [feet] : []),
  ];
  const update = (cam: ViewWedge, force = false) => {
    const yaw = Math.atan2(cam.dirX ?? 0, cam.dirZ ?? 0);
    const half = cam.half ?? Math.PI;
    const grown = growing && carpet !== undefined;
    if (grown) growing = growCells(cam.x, cam.z, force ? Infinity : CELLS_PER_UPDATE);
    if (!force && !grown && last) {
      const turn = Math.abs(Math.atan2(Math.sin(yaw - last.yaw), Math.cos(yaw - last.yaw)));
      const moved = Math.hypot(cam.x - last.x, cam.z - last.z);
      if (moved < REFRESH_DISTANCE && turn < REFRESH_TURN && Math.abs(half - last.half) < 0.02)
        return;
      if (moved >= REFRESH_DISTANCE) growing = true;
    }
    last = { x: cam.x, z: cam.z, yaw, half };
    const seenAt = wedgeTest(cam);
    for (const layer of layers) layer.begin();
    nearest.length = 0;
    treeBuckets.forEachNear(cam.x, cam.z, drawDistance, (i, d2) => {
      const k = treeCols.kind[i]!;
      const x = treeCols.x[i]!;
      const y = treeCols.y[i]!;
      const z = treeCols.z[i]!;
      const size = treeCols.scale[i]!;
      if (shadows && d2 < shadowD * shadowD)
        put(casters.meshes[k]!, x, y, z, treeCols.yaw[i]!, size);
      if (!seenAt(x - cam.x, z - cam.z)) return;
      if (d2 < nearD * nearD) nearest.push({ i, d2 });
      else if (d2 < midD * midD) put(mid.meshes[k]!, x, y, z, treeCols.yaw[i]!, size);
      else put(distant.meshes[k]!, x, y, z, 0, size);
    });
    // Front to back, so near crowns hide far ones before they are shaded.
    nearest.sort((a, b) => a.d2 - b.d2);
    for (const { i } of nearest)
      put(
        near.meshes[treeCols.kind[i]!]!,
        treeCols.x[i]!,
        treeCols.y[i]!,
        treeCols.z[i]!,
        treeCols.yaw[i]!,
        treeCols.scale[i]!,
      );
    if (feet && heightAt) layFeet(feet.meshes[0]!, nearest, trees, heightAt);
    for (const m of casters.meshes) casterCount.set(m, m.count);
    coverBuckets.forEachNear(cam.x, cam.z, drawDistance, (i, d2) => {
      const k = coverCols.kind[i]!;
      const reach = coverReach[k]!;
      const x = coverCols.x[i]!;
      const z = coverCols.z[i]!;
      if (d2 > reach * reach || !seenAt(x - cam.x, z - cam.z)) return;
      const mesh = coverLayer.meshes[k]!;
      const size = coverCols.scale[i]!;
      // A drift is a hand high and two metres wide: level on a slope, half of it hangs in the air.
      if (surfaceAt && lying[k])
        put(
          mesh,
          x,
          surfaceAt(x, z),
          z,
          coverCols.yaw[i]!,
          size,
          slopeAt(surfaceAt, x, z, size * 0.4),
        );
      else put(mesh, x, coverCols.y[i]!, z, coverCols.yaw[i]!, size);
    });
    if (carpetLayer && farCarpet)
      for (const [key, c] of cells) {
        const at = key.split('/');
        const mx = (Number(at[0]) + 0.5) * CARPET_CELL - cam.x;
        const mz = (Number(at[1]) + 0.5) * CARPET_CELL - cam.z;
        const away = Math.hypot(mx, mz);
        const slack = CARPET_CELL * 0.75;
        // One plant in a few stands for its patch out here, larger to cover the same ground.
        if (away + slack > carpetReach * FAR_CARPET.from && away - slack < farReach)
          for (let i = 0; i < c.x.length; i += FAR_CARPET.stride) {
            const kind = c.kind[i]!;
            const dx = c.x[i]! - cam.x;
            const dz = c.z[i]! - cam.z;
            const d = Math.hypot(dx, dz) / carpetReach;
            const grow = Math.min(
              1,
              (d - FAR_CARPET.from) / 0.2,
              (FAR_CARPET.reach - d) / (FAR_CARPET.reach * 0.3),
            );
            if (grow <= 0.05 || !showsFar(farKinds[kind]!.form) || !seenAt(dx, dz)) continue;
            const big = farKinds[kind]!.form === 'SAPLING' ? 1 : FAR_CARPET.grow;
            put(
              farCarpet.meshes[kind]!,
              c.x[i]!,
              c.y[i]!,
              c.z[i]!,
              c.yaw[i]!,
              c.size[i]! * big * grow,
            );
          }
        if (away - slack > carpetReach) continue;
        for (let i = 0; i < c.x.length; i++) {
          const dx = c.x[i]! - cam.x;
          const dz = c.z[i]! - cam.z;
          const edge = (1 - Math.hypot(dx, dz) / carpetReach) / CARPET_FADE;
          if (edge <= 0.05 || !seenAt(dx, dz)) continue;
          const size = c.size[i]! * Math.min(1, edge);
          put(carpetLayer.meshes[c.kind[i]!]!, c.x[i]!, c.y[i]!, c.z[i]!, c.yaw[i]!, size);
        }
      }
    for (const layer of layers) layer.end();
  };

  const renderer = opts.renderer;
  return {
    root,
    weathered: forest.weathered,
    materials,
    update,
    sway(dt, day = 1) {
      forest.wind.fchDay.value = day;
      forest.wind.fchWind.value += dt;
    },
    triangles,
    get impostorTextures() {
      return impostors.map((i) => i.material.map!);
    },
    rebakeImpostors() {
      if (!renderer) return;
      for (const impostor of impostors) {
        const old = impostor.material.map;
        impostor.material.map = bakeImpostor(renderer, impostor.model, impostor.maps).texture;
        old?.dispose();
      }
    },
    dispose() {
      for (const d of disposables) d.dispose();
      for (const i of impostors) i.material.map?.dispose();
      for (const layer of layers) for (const m of layer.meshes) m.dispose();
    },
  };
}
