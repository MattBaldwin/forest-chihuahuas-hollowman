import {
  type BufferGeometry,
  type Camera,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  Sphere,
  Vector3,
} from 'three';

/** One model of a plant or stone, drawn up to `until` metres from the camera. */
export interface Level {
  geometry: BufferGeometry;
  until: number;
}
/** A simple stand-in that only casts the shadow. */
export interface Caster {
  geometry: BufferGeometry;
  material: Material;
  depth?: Material;
}
export interface Crop {
  material: Material;
  levels: readonly Level[];
  casters?: readonly Caster[];
  /** Casts only this near the camera (m), for low plants; as far as shadows go otherwise. */
  castWithin?: number;
  /** Not drawn nearer than this (m): what must never be seen up close. */
  from?: number;
  /** Instances, 16 floats each, and their tints, 3 floats each. */
  matrices: Float32Array;
  colors: Float32Array;
  /** Instances this close together (m) are kept, dropped and simplified as one. */
  cell: number;
  /** How far an instance's shape reaches from its foot (m). */
  reach: number;
}

/** The least of their usual distance at which finer models give way when a view costs too much. */
const NEAREST = 0.45;
/** The most that share changes in one update: at once, a whole bank of plants would switch. */
const EASE = 0.01;
/** A camera that moves this far between two updates (m) was put there, not carried. */
const JUMP = 4;

/** Flashlights and fires throw shadows of what stands within this of the camera (m). */
const LAMP_REACH = 14;

interface Cell {
  sphere: Sphere;
  start: number;
  count: number;
}
interface Row {
  crop: Crop;
  cells: Cell[];
  meshes: InstancedMesh[];
  casters: InstancedMesh[];
  /** Triangles of one instance: by level, and of its shadow. */
  cost: number[];
  shadow: number;
}
/** A cell in view, `d` metres away. */
interface Seen {
  row: Row;
  d: number;
  count: number;
}

/** Orders a crop's instances by cell, so a cell is one run of the arrays. */
export function cells(crop: Crop): Cell[] {
  const n = crop.colors.length / 3;
  const m = crop.matrices;
  const key = (i: number) =>
    Math.floor(m[i * 16 + 12]! / crop.cell) * 4096 + Math.floor(m[i * 16 + 14]! / crop.cell);
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => key(a) - key(b) || a - b);
  const matrices = new Float32Array(n * 16);
  const colors = new Float32Array(n * 3);
  const out: Cell[] = [];
  const at = new Vector3();
  let last = Number.NaN;
  order.forEach((i, k) => {
    matrices.set(m.subarray(i * 16, i * 16 + 16), k * 16);
    colors.set(crop.colors.subarray(i * 3, i * 3 + 3), k * 3);
    if (key(i) !== last) out.push({ sphere: new Sphere(), start: k, count: 0 });
    last = key(i);
    out.at(-1)!.count++;
  });
  crop.matrices = matrices;
  crop.colors = colors;
  for (const c of out) {
    const { center } = c.sphere;
    center.set(0, 0, 0);
    for (let k = c.start; k < c.start + c.count; k++)
      center.add(at.fromArray(matrices, k * 16 + 12).multiplyScalar(1 / c.count));
    for (let k = c.start; k < c.start + c.count; k++) {
      const size = Math.hypot(matrices[k * 16]!, matrices[k * 16 + 1]!, matrices[k * 16 + 2]!);
      const far = at.fromArray(matrices, k * 16 + 12).distanceTo(center) + crop.reach * size;
      c.sphere.radius = Math.max(c.sphere.radius, far);
    }
  }
  return out;
}

/**
 * Everything the trial (#315) scatters: draws only what the camera can see, each cell with the
 * model for its distance, and casts shadows from simple stand-ins near the camera. It works on
 * positions alone, so a generated forest goes through it as well as this one.
 */
export class Scatter {
  readonly root = new Group();
  private readonly detail: number;
  private readonly shadowReach: number;
  private readonly rows: Row[] = [];
  private readonly frustum = new Frustum();
  private readonly view = new Matrix4();
  private readonly eye = new Vector3(Infinity, 0, 0);
  private readonly last = new Matrix4();
  private readonly sphere = new Sphere();
  private readonly limit: number;
  /** The share of their usual distance at which the finer models end, for this view. */
  private near = 1;

  /**
   * `detail` scales the distances at which models change; shadows are cast within `shadowReach`.
   * A view that would take more than `limit` triangles, shadows included, changes to its simpler
   * models sooner, so a thicket costs no more than a clearing. How far things are drawn stays.
   */
  constructor(detail: number, shadowReach: number, limit = Infinity) {
    this.detail = detail;
    this.shadowReach = shadowReach;
    this.limit = limit;
    this.root.name = 'look-trial-scatter';
  }

  add(crop: Crop): void {
    const n = crop.colors.length / 3;
    if (!n) return;
    const list = cells(crop);
    const mesh = (geometry: BufferGeometry, material: Material) => {
      const m = new InstancedMesh(geometry, material, n);
      m.instanceColor = new InstancedBufferAttribute(new Float32Array(n * 3), 3);
      m.count = 0;
      // Culled here, by cell; three would only ever see one ball round the whole forest.
      m.frustumCulled = false;
      this.root.add(m);
      return m;
    };
    const meshes = crop.levels.map((l) => {
      const m = mesh(l.geometry, crop.material);
      m.receiveShadow = true;
      return m;
    });
    const casters = (this.shadowReach > 0 ? (crop.casters ?? []) : []).map((c) => {
      const m = mesh(c.geometry, c.material);
      m.castShadow = true;
      if (c.depth) m.customDepthMaterial = c.depth;
      // Empty except while a shadow map is drawn, so the picture never shows the stand-in.
      m.onBeforeShadow = (_r, _o, _camera, light) => {
        // The sun's view is square-on; a flashlight or fire only throws the nearest shadows.
        const all = (light as { isOrthographicCamera?: boolean }).isOrthographicCamera;
        m.count = (all ? m.userData.casting : m.userData.near) as number;
      };
      m.onAfterShadow = () => void (m.count = 0);
      m.userData.casting = m.userData.near = 0;
      return m;
    });
    this.rows.push({
      crop,
      cells: list,
      meshes,
      casters,
      cost: crop.levels.map((l) => triangles(l.geometry)),
      shadow: casters.reduce((sum, m) => sum + triangles(m.geometry), 0),
    });
  }

  update(camera: Camera): void {
    camera.updateMatrixWorld();
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const still = this.view.equals(this.last);
    if (still && this.near === this.goal) return;
    this.last.copy(this.view);
    this.frustum.setFromProjectionMatrix(this.view);
    const moved = this.eye.distanceTo(this.to.setFromMatrixPosition(camera.matrixWorld));
    this.eye.copy(this.to);
    if (!still) this.goal = this.share();
    const step = moved < JUMP ? EASE : 1;
    this.near += Math.min(step, Math.max(-step, this.goal - this.near));
    for (const row of this.rows) this.fill(row);
  }
  private goal = 1;
  private readonly to = new Vector3();

  /** Which model a thing `d` metres away gets, or -1 for none. */
  private level({ levels }: Crop, d: number, near: number): number {
    const last = levels.length - 1;
    return levels.findIndex((l, i) => d < l.until * this.detail * (i < last ? near : 1));
  }

  private inView({ center, radius }: Sphere): boolean {
    this.sphere.center.copy(center);
    this.sphere.radius = radius;
    return this.frustum.intersectsSphere(this.sphere);
  }

  /** The largest share of the usual distances that keeps this view within the limit. */
  private share(): number {
    if (this.limit === Infinity) return 1;
    let fixed = 0;
    const seen: Seen[] = [];
    for (const row of this.rows) {
      const reach = Math.min(this.shadowReach, row.crop.castWithin ?? Infinity);
      for (const { sphere, count } of row.cells) {
        const d = this.away(sphere.center);
        if (row.shadow && d - Math.min(sphere.radius, row.crop.cell) < reach)
          fixed += row.shadow * count;
        if (d < (row.crop.from ?? 0) || this.level(row.crop, d, 1) < 0) continue;
        if (this.inView(sphere)) seen.push({ row, d, count });
      }
    }
    const cost = (near: number) =>
      seen.reduce((n, o) => n + o.row.cost[this.level(o.row.crop, o.d, near)]! * o.count, fixed);
    let near = 1;
    while (near > NEAREST && cost(near) > this.limit) near -= 0.05;
    return Math.max(near, NEAREST);
  }

  private away(p: Vector3): number {
    return Math.hypot(p.x - this.eye.x, p.z - this.eye.z);
  }

  private fill({ crop, cells: list, meshes, casters }: Row): void {
    for (const m of meshes) m.count = 0;
    // The nearest first, so that a lamp's share is the front of the list.
    const reach = Math.min(this.shadowReach, crop.castWithin ?? Infinity);
    let casting = 0;
    let near = 0;
    if (casters.length)
      for (const [from, to] of [
        [-Infinity, Math.min(LAMP_REACH, reach)],
        [LAMP_REACH, reach],
      ] as const) {
        for (const c of list) {
          const d = this.away(c.sphere.center) - Math.min(c.sphere.radius, crop.cell);
          if (d < from || d >= to) continue;
          for (const m of casters) copy(crop, c, m, casting);
          casting += c.count;
        }
        if (from < 0) near = casting;
      }
    for (const c of list) {
      const d = this.away(c.sphere.center);
      if (d < (crop.from ?? 0)) continue;
      const level = this.level(crop, d, this.near);
      if (level < 0 || !this.inView(c.sphere)) continue;
      const m = meshes[level]!;
      copy(crop, c, m, m.count);
      m.count += c.count;
    }
    for (const m of meshes) {
      m.visible = m.count > 0;
      upload(m, m.count);
    }
    for (const m of casters) {
      m.userData.casting = casting;
      m.userData.near = near;
      m.visible = casting > 0;
      upload(m, casting);
    }
  }
}

function triangles(g: BufferGeometry): number {
  return (g.getIndex()?.count ?? g.getAttribute('position').count) / 3;
}

function copy(crop: Crop, c: Cell, m: InstancedMesh, at: number): void {
  const end = c.start + c.count;
  m.instanceMatrix.array.set(crop.matrices.subarray(c.start * 16, end * 16), at * 16);
  m.instanceColor!.array.set(crop.colors.subarray(c.start * 3, end * 3), at * 3);
}

function upload(m: InstancedMesh, n: number): void {
  if (!n) return;
  for (const a of [m.instanceMatrix, m.instanceColor!]) {
    a.clearUpdateRanges();
    a.addUpdateRange(0, n * a.itemSize);
    a.needsUpdate = true;
  }
}
