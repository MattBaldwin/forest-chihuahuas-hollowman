import {
  type BufferAttribute,
  BufferGeometry,
  type Camera,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedInterleavedBuffer,
  InstancedMesh,
  type InterleavedBuffer,
  InterleavedBufferAttribute,
  type Material,
  Matrix4,
  type PerspectiveCamera,
  Sphere,
  Vector2,
  Vector3,
} from 'three';
import { STALK } from './builder';
import { TRUNK_REACH } from './openings';

/** One model of a plant or stone, drawn up to `until` metres from the camera. */
export interface Level {
  geometry: BufferGeometry;
  until: number;
  /** Reaches that far on every preset and however little room there is. */
  firm?: boolean;
  /** If not the crop's own. */
  material?: Material;
  /** The limiter reckons with this one instead: what the simpler model saves stays saved. */
  counts?: BufferGeometry | undefined;
}
/** A simple stand-in that only casts the shadow. */
/** A flashlight's view, not one of the six square ones of a fire. */
const isTorch = (c: Camera): c is PerspectiveCamera =>
  (c as Partial<PerspectiveCamera>).isPerspectiveCamera === true &&
  (c as PerspectiveCamera).fov !== 90;

/**
 * Moves what a light's view `mv` shows straight away from the light, by `by` m at the nearest of
 * `places`: larger as it is further, it keeps its outline to the pixel.
 */
export function setBack(
  mv: Matrix4,
  by: number,
  places: ArrayLike<number>,
  light: { matrixWorld: Matrix4 },
): void {
  const [x, y, z] = light.matrixWorld.elements.slice(12) as [number, number, number];
  let near = Infinity;
  for (let i = 12; i < places.length; i += 16)
    near = Math.min(near, Math.hypot(places[i]! - x, places[i + 1]! - y, places[i + 2]! - z));
  const k = 1 + by / Math.max(near, 1);
  for (let i = 0; i < 16; i++) if (i % 4 < 3) mv.elements[i]! *= k;
}

export interface Caster {
  geometry: BufferGeometry;
  material: Material;
  depth?: Material;
  /**
   * How far behind the middle of it (m) its shadow in a flashlight starts. The stand-in is coarser
   * than what is drawn and stuck out of it: light that grazed a tent's roof left blots on the cloth
   * that crawled with every step. What stands before it still throws its shadow on it.
   */
  behind?: number;
}
export interface Crop {
  material: Material;
  levels: readonly Level[];
  casters?: readonly Caster[];
  /** Casts only this near the camera (m), for what is ankle-high; otherwise wherever it shows. */
  castWithin?: number;
  /** Not drawn nearer than this (m): what must never be seen up close. */
  from?: number;
  /**
   * The finest model stays at least this far out (m), however little room there is: for what people
   * made, whose far model has lost its ropes and ties. Plants give way first.
   */
  keep?: number;
  /**
   * The same for what covers the ground: at a player's feet it is as fine on a wide screen, which
   * takes in more of the forest, as on a tall one. What is far off gives way for it.
   */
  floor?: number;
  /** Few and big, so it holds on to `floor` until all other cover has given way. */
  stays?: boolean;
  /** Out to here (m) it is never plainer than its second model: the next would show for what it is. */
  second?: number;
  /** How long one model takes to give way to the next (s), if not as long as the rest. */
  takes?: number;
  /** Instances, 16 floats each, and their tints, 3 floats each. */
  matrices: Float32Array;
  colors: Float32Array;
  /** Instances this close together (m) are kept, dropped and simplified as one. */
  cell: number;
  /** How far an instance's shape reaches from its foot (m). */
  reach: number;
}

/** The most that share changes in a second: at once, a whole bank of plants would switch. */
const EASE = 0.3;
/**
 * Finer models only come back this far (m) from where they were last held back. The follow camera
 * circles the player, so without it models would switch to and fro as someone turns on the spot.
 */
const HOLD = 10;
/** The cost is worked out again whenever the camera has moved this far (m). */
const STRIDE = 0.5;
/** Or whenever everything else takes this many triangles more or fewer than it did. */
const NOTABLE = 1500;
/** Or that many have moved this far (m). */
const WALKED = 15;
/** The headings the cost is worked out for, and the shares of the distance that are tried. */
const HEADINGS = 36;
const SHARES = Array.from({ length: 27 }, (_, i) => (i < 16 ? 1 - 0.05 * i : 0.36 - 0.01 * i));
/**
 * Where even this share is too much, the ground at the player's feet (`floor`) gives way as well,
 * bit by bit and no further than it must. What people made never does (`keep`): a tent that turns
 * into its plain model beside the player is seen by everyone.
 */
const LEAST = 0.2;
/** How much of a promise still holds at a share: all of it at `from`, down to nothing 0.05 below. */
const holds = (near: number, from: number) => Math.min(1, Math.max(0, 1 + (near - from) / 0.05));
/** A camera that moves this far between two updates (m) was put there, not carried. */
const JUMP = 4;

/** How long one model takes to dissolve into the next (s). */
const SWAP = 0.5;
/** A finer model comes back this much nearer than it went, so nobody can stand on the line. */
const BACK = 0.95;
/** Longer than this (s) no model waits for room to dissolve: it changes at once. */
const PATIENCE = 0.8;
/** A cell that is out of the picture: whatever it changes to, nobody sees it change. */
const UNSEEN = -2;
/** What no cell ever is: its lists have still to be filled. */
const NEVER = -9;
/** As far off as can be: a list that lacks nothing, and one that only holds what it need not. */
const NOTHING = Infinity;
const LATER = 1e6;
/** How far the camera moves (m) before fading shadows are given their strength again. */
const NUDGE = 0.1;

/**
 * What goes to the graphics card in one picture: at most this many bytes in this many lists (the
 * last one may go over). A step or a turn rarely needs as much; being put somewhere else does, and
 * a phone stutters over megabytes at once (#412). The nearest goes first, the rest with the next
 * pictures.
 */
export const SENDS = { bytes: 400_000, lists: 100 } as const;
/** An instance's place, 16 floats, and its tint, 3 more: sent together, for each call costs. */
const PLACE = 16;
const EACH = PLACE + 3;

/** How many metres the shadow of something low, or a lamp's, takes to come in (m). */
const THIN = 5;
/** The ground may lie this much lower where a shadow falls than where it starts (m). */
const DIP = 3;
/** Straight up casts nothing sideways: the light when nobody says where it is. */
const OVERHEAD = new Vector3(0, 1, 0);

/** Flashlights and fires throw shadows of what stands within this of the camera (m). */
export const LAMP_REACH = 14;

interface Cell {
  sphere: Sphere;
  /** What casts here: how high and how wide it stands (m). */
  high: number;
  wide: number;
  start: number;
  count: number;
  /** The model it has (-1 none), the one it comes from, how far along that is and how long it waits. */
  shown: number;
  old: number;
  done: number;
  waits: number;
  /** 2 where a lamp throws its shadow as well as the sun or moon, 1 for those alone, or 0. */
  cast: number;
}
interface Row {
  crop: Crop;
  /** Whether it can go with the tree it stands at (`standing`). */
  goes: boolean;
  cells: Cell[];
  meshes: InstancedMesh[];
  casters: InstancedMesh[];
  /** Triangles of one instance: by level, and of its shadow. */
  cost: number[];
  /** The same as the limiter reckons it (`Level.counts`). */
  counts: number[];
  shadow: number;
  /** What its lists were last filled with, cell by cell: the model, and whether and how it casts. */
  drawn: Int8Array;
  /** Its cells, nearest first as seen from `from`. Without `nearFirst` they stay as they are. */
  order: Cell[];
  from: Vector3;
  /** What each of `meshes` lists now, cell by cell. */
  listed: Cell[][];
  cast: Int8Array;
  /** And what the lists of its shadows do. */
  thrown: Cell[];
  /** Every instance's place and tint, as its lists take them. */
  both: Float32Array;
  /** Its order is new and not in its lists yet; its shadows fade and have not been told. */
  sorted: boolean;
  nudged: boolean;
}
/**
 * How far out (m) each batch of the drawing order begins. Within one, models that share a material
 * stay together: changing it costs time of its own.
 */
const BATCHES = [0, 6, 12, 20, 32, 50] as const;
/** What hardly hides anything comes after all of them, but before the sky (10). */
export const LAST = BATCHES.length + 1;
/** The order holds until the camera has gone this far (m)... */
const RESORT = 3;
/** ...and is then made anew for this many crops in one picture, so it never costs a lot at once. */
const RESORTS = 3;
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
    if (key(i) !== last)
      out.push({
        sphere: new Sphere(),
        high: 0,
        wide: 0,
        start: k,
        count: 0,
        shown: UNSEEN,
        old: -1,
        done: 1,
        waits: 0,
        cast: 0,
      });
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
  private readonly sun: Vector3;
  private readonly lit = new Vector3();
  private readonly rows: Row[] = [];
  private readonly frustum = new Frustum();
  private readonly view = new Matrix4();
  private readonly eye = new Vector3(Infinity, 0, 0);
  private readonly last = new Matrix4();
  private readonly limit: number;
  /** Nothing goes over this, whatever is dissolving: `limit`, and room for some to dissolve in. */
  private readonly most: number;
  /** Triangles of the last picture, shadows and `others` included, and cells that were dissolving. */
  drawn = 0;
  swapping = 0;
  /** Cells that had to change at once since the start, for want of room. */
  jumped = 0;
  others = 0;
  /** And what else is only drawn when it is in view: where, and how many triangles. */
  apart: { sphere: Sphere; cost: number }[] = [];
  /** Whether a flashlight or fire throws shadows now: what is near is then drawn once more. */
  lamp = true;
  /** The share of their usual distance at which the finer models end. */
  near = 1;

  /**
   * `detail` scales the distances at which models change. Shadows show up to `shadowReach` from the
   * camera, away from `sun` (towards the light, kept up to date by whoever owns it).
   * Where a view in any direction would take more than `limit` triangles, shadows included, simpler
   * models take over sooner, so a thicket costs no more than a clearing. How far things are drawn
   * stays. `others` is what else is drawn, and counts towards the limit. While one model dissolves
   * into the next both are drawn, in `room` triangles more: where that is full, the others wait.
   */
  constructor(detail: number, shadowReach: number, limit = Infinity, room = 0, sun = OVERHEAD) {
    this.detail = detail;
    this.shadowReach = shadowReach;
    this.sun = sun;
    this.limit = limit;
    this.most = limit + room;
    this.root.name = 'look-trial-scatter';
  }

  private nearFirst = false;
  /** Draws what is close first, so that what it hides is never painted. May change at any time. */
  drawNearFirst(on: boolean): void {
    if (this.nearFirst === on) return;
    this.nearFirst = on;
    // Every list is made anew with the next picture, even if nobody moves.
    this.last.makeScale(0, 0, 0);
    for (const row of this.rows) {
      row.from.setScalar(Infinity);
      row.drawn.fill(NEVER);
      if (on) this.sort(row);
      else row.order = [...row.cells];
      for (const m of row.meshes) m.renderOrder = 0;
    }
  }

  add(crop: Crop): void {
    const n = crop.colors.length / 3;
    if (!n) return;
    const list = cells(crop);
    const mesh = (geometry: BufferGeometry, material: Material) => {
      const m = new InstancedMesh(geometry, material, 0);
      // Culled here, by cell; three would only ever see one ball round the whole forest.
      m.frustumCulled = false;
      this.root.add(m);
      return m;
    };
    const meshes = crop.levels.map((l) => {
      // Its own list of how far each instance has dissolved, over buffers it shares.
      const m = mesh(shared(l.geometry), l.material ?? crop.material);
      const list = new InstancedInterleavedBuffer(new Float32Array(n * EACH), EACH, 1);
      const part = (size: number, from: number) =>
        new InterleavedBufferAttribute(list, size, from) as unknown as InstancedBufferAttribute;
      m.instanceMatrix = part(PLACE, 0);
      m.instanceColor = part(3, PLACE);
      m.geometry.setAttribute('aSwap', new InstancedBufferAttribute(new Float32Array(n), 1));
      m.receiveShadow = true;
      return m;
    });
    const casters = (this.shadowReach > 0 ? (crop.casters ?? []) : []).map((c) => {
      const m = mesh(c.geometry, c.material);
      // Apart: as someone walks, how strong a shadow is changes far more often than where it is.
      m.instanceMatrix = new InstancedBufferAttribute(new Float32Array(n * PLACE), PLACE);
      m.instanceColor = new InstancedBufferAttribute(new Float32Array(n * 3), 3);
      m.castShadow = true;
      if (c.depth) m.customDepthMaterial = c.depth;
      // Empty except while a shadow map is drawn, so the picture never shows the stand-in.
      m.onBeforeShadow = (_r, _o, _camera, light) => {
        // The sun's view is square-on; a flashlight or fire only throws the nearest shadows.
        const all = (light as { isOrthographicCamera?: boolean }).isOrthographicCamera;
        m.count = (all ? m.userData.casting : m.userData.near) as number;
        if (c.behind && isTorch(light)) setBack(m.modelViewMatrix, c.behind, crop.matrices, light);
      };
      m.onAfterShadow = () => void (m.count = 0);
      m.userData.casting = m.userData.near = 0;
      return m;
    });
    stand(list, crop, casters);
    const both = new Float32Array(n * EACH);
    for (let i = 0; i < n; i++) {
      both.set(crop.matrices.subarray(i * PLACE, (i + 1) * PLACE), i * EACH);
      both.set(crop.colors.subarray(i * 3, i * 3 + 3), i * EACH + PLACE);
    }
    this.rows.push({
      crop,
      goes: goes(crop),
      cells: list,
      meshes,
      casters,
      cost: crop.levels.map((l) => triangles(l.geometry)),
      counts: crop.levels.map((l) => triangles(l.counts ?? l.geometry)),
      shadow: casters.reduce((sum, m) => sum + triangles(m.geometry), 0),
      drawn: new Int8Array(list.length).fill(NEVER),
      order: [...list],
      from: new Vector3(Infinity),
      listed: [],
      cast: new Int8Array(list.length).fill(NEVER),
      thrown: [],
      both,
      sorted: false,
      nudged: false,
    });
  }

  /** `now` in seconds, for the pace at which models change. */
  update(camera: Camera, now = 0): void {
    const passed = Math.min(0.1, Math.max(0, now - this.now));
    this.now = now;
    camera.updateMatrixWorld();
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // Someone who stands still sees others come, too, and what those take the plants must give up.
    const all = this.apart.reduce((sum, o) => sum + o.cost, this.others);
    // Nor do they stay where they are: one may come round from behind the camera.
    const [x, z] = [0, 2].map((k) =>
      this.apart.reduce((sum, o) => sum + o.cost * o.sphere.center.getComponent(k), 0),
    ) as [number, number];
    const about = Math.abs(x - this.about.x) + Math.abs(z - this.about.y) > NOTABLE * WALKED;
    const joined = about || this.lamp !== this.lampThen || Math.abs(all - this.counted) > NOTABLE;
    const still = this.view.equals(this.last) && this.sun.equals(this.lit) && !joined;
    const settled = !this.swapping && !this.waiting && !this.owed;
    if (still && this.near === this.goal && settled) return;
    this.last.copy(this.view);
    this.lit.copy(this.sun);
    this.frustum.setFromProjectionMatrix(this.view);
    const moved = this.eye.distanceTo(this.to.setFromMatrixPosition(camera.matrixWorld));
    this.eye.copy(this.to);
    const put = moved >= JUMP;
    // The very first time nobody is looking yet: all is listed, and the warm-up sends it in steps.
    const first = moved === Infinity;
    if (put || joined || this.eye.distanceTo(this.asked) > STRIDE) {
      this.asked.copy(this.eye);
      const left = all < this.counted - NOTABLE;
      this.counted = all;
      this.lampThen = this.lamp;
      this.about.set(x, z);
      const share = this.share(camera as PerspectiveCamera);
      if (put || left || share <= this.goal || this.eye.distanceTo(this.held) > HOLD) {
        if (share < 1 || put) this.held.copy(this.eye);
        this.goal = share;
      }
    }
    const step = put ? 1 : EASE * passed;
    this.near += Math.min(step, Math.max(-step, this.goal - this.near));
    this.choose(put ? Infinity : passed);
    const nudged = this.eye.distanceTo(this.shaded) > NUDGE;
    if (nudged) this.shaded.copy(this.eye);
    let sorts = put ? Infinity : RESORTS;
    this.jobs.length = 0;
    for (const row of this.rows) {
      if (this.nearFirst && !(row.from.distanceTo(this.eye) < RESORT) && sorts-- > 0) {
        this.sort(row);
        row.sorted = true;
      }
      row.nudged ||= nudged;
      const models = this.unlisted(row);
      if (models < NOTHING) this.jobs.push({ row, shadows: false, first: models });
      const shadows = row.casters.length ? this.unthrown(row) : NOTHING;
      if (shadows < NOTHING) this.jobs.push({ row, shadows: true, first: shadows });
    }
    this.jobs.sort((a, b) => a.first - b.first);
    const left = { bytes: SENDS.bytes, lists: SENDS.lists };
    this.owed = 0;
    for (const { row, shadows } of this.jobs) {
      if (!first && (left.bytes <= 0 || left.lists <= 0)) this.owed++;
      else for (const m of shadows ? this.shade(row) : this.fill(row)) upload(m, left);
    }
  }
  private readonly jobs: { row: Row; shadows: boolean; first: number }[] = [];
  /** Lists that still have to be sent, for want of room in the last picture (`SENDS`). */
  owed = 0;

  /**
   * What stands at a spot and goes with the tree there, crown and roots: the model each is drawn
   * with now.
   */
  standing(
    x: number,
    z: number,
  ): { geometry: BufferGeometry; material: Material; matrix: Float32Array; color: Float32Array }[] {
    return this.rows.flatMap(({ crop, goes, cells: list }) => {
      if (!goes) return [];
      return list.flatMap((c) => {
        if (Math.hypot(c.sphere.center.x - x, c.sphere.center.z - z) > crop.cell * 2 + TRUNK_REACH)
          return [];
        const level = crop.levels[c.shown < 0 ? 0 : c.shown]!;
        const out = [];
        for (let k = c.start; k < c.start + c.count; k++) {
          const m = crop.matrices.subarray(k * 16, k * 16 + 16);
          if (Math.hypot(m[12]! - x, m[14]! - z) >= TRUNK_REACH) continue;
          const color = crop.colors.subarray(k * 3, k * 3 + 3);
          const material = level.material ?? crop.material;
          out.push({ geometry: level.geometry, material, matrix: m, color });
        }
        return out;
      });
    });
  }

  private readonly shaded = new Vector3(Infinity, 0, 0);
  private goal = 1;
  private waiting = 0;
  private now = 0;
  /** Where the cost was last worked out, and where models were last held back. */
  private readonly asked = new Vector3(Infinity, 0, 0);
  private readonly held = new Vector3(Infinity, 0, 0);
  /** All that is drawn besides, as it was then. */
  private counted = 0;
  private lampThen = true;
  /** Where, all together: triangles times metres. */
  private readonly about = new Vector2();
  private readonly to = new Vector3();

  /** Which model a thing `d` metres away gets, or -1 for none. */
  private level(
    { levels, keep = 0, floor = 0, stays, second = 0 }: Crop,
    d: number,
    near: number,
  ): number {
    const last = levels.length - 1;
    if (d < keep || d < floor * holds(near, stays ? LEAST - 0.05 : LEAST)) return 0;
    for (let i = 0; i <= last; i++) {
      const { until, firm } = levels[i]!;
      const reach = firm ? until : until * this.detail * (i < last ? near : 1);
      if (d < Math.max(reach, i === 1 ? second : 0)) return i;
    }
    return -1;
  }

  /** The model a cell should have. Coming back to a finer one takes a little more than going. */
  private wanted(crop: Crop, d: number, shown: number): number {
    if (d < (crop.from ?? 0)) return -1;
    const level = this.level(crop, d, this.near);
    if (shown === UNSEEN || level < 0 || (shown >= 0 && level >= shown)) return level;
    const back = this.level(crop, d / BACK, this.near);
    return back < 0 || (shown >= 0 && back > shown) ? shown : back;
  }

  /** Gives every cell in view its model, and lets as many dissolve at once as there is room for. */
  private choose(passed: number): void {
    const queue: { c: Cell; want: number; cost: number[]; gain: number }[] = [];
    let sum = this.others;
    for (const o of this.apart) if (this.inView(o.sphere)) sum += o.cost;
    this.swapping = 0;
    for (const { crop, cells: list, cost, shadow } of this.rows) {
      const of = (level: number) => cost[level] ?? 0;
      for (const c of list) {
        const d = this.away(c.sphere.center);
        // Once for the sun or moon, and near the camera again for the flashlight.
        if (shadow) {
          const lamp = this.close(crop, c) < LAMP_REACH;
          c.cast = lamp ? 2 : +this.casts(crop, c, true);
          sum += shadow * c.count * (this.lamp ? c.cast : Math.min(1, c.cast));
        }
        if (!this.inView(c.sphere)) {
          c.shown = UNSEEN;
          c.done = 1;
          c.waits = 0;
          continue;
        }
        // Steps of a third of a tenth never add up to quite one: near enough is done.
        if (c.done < 1) {
          c.done += passed / (crop.takes ?? SWAP);
          if (c.done > 0.999) c.done = 1;
        }
        // Whoever is put somewhere finds everything there as if they had just come.
        if (passed === Infinity) c.shown = UNSEEN;
        const want = this.wanted(crop, d, c.shown);
        if (c.shown === UNSEEN) {
          c.shown = want;
          c.done = 1;
        }
        sum += of(c.shown) * c.count;
        if (c.done < 1) {
          sum += of(c.old) * c.count;
          this.swapping++;
        } else if (want === c.shown) c.waits = 0;
        else queue.push({ c, want, cost, gain: (of(c.shown) - of(want)) * c.count });
      }
    }
    // Whoever has waited longest first, and what makes the picture cheaper before what adds to it.
    queue.sort((a, b) => b.c.waits - a.c.waits || b.gain - a.gain);
    this.waiting = 0;
    for (const { c, want, cost, gain } of queue) {
      const more = (cost[want] ?? 0) * c.count;
      const fits = sum + more <= this.most;
      if (!fits && (gain <= 0 || (c.waits < PATIENCE && sum <= this.most))) {
        c.waits += passed;
        this.waiting++;
        continue;
      }
      c.old = c.shown;
      c.shown = want;
      c.waits = 0;
      c.done = fits ? 0 : 1;
      sum += fits ? more : -gain;
      if (fits) this.swapping++;
      else this.jumped++;
    }
    this.drawn = sum;
  }

  private inView({ center, radius }: Sphere): boolean {
    for (const p of this.frustum.planes) if (p.distanceToPoint(center) < -radius) return false;
    return true;
  }

  /** The largest share of the usual distances that keeps every heading from here within the limit. */
  private share({ fov, aspect }: PerspectiveCamera): number {
    if (this.limit === Infinity) return 1;
    const half = Math.atan(Math.tan((fov * Math.PI) / 360) * aspect);
    let fixed = this.others;
    /** For each share, how much what it costs beyond the last one changes between headings. */
    const turns = SHARES.map(() => new Float64Array(HEADINGS + 1));
    // And what it all costs at the first.
    const always = new Float64Array(HEADINGS + 1);
    /** The headings a thing is in view for: the middle one, and how far either way. */
    const span = ({ center, radius }: Sphere, d: number): [number, number] => [
      Math.atan2(center.x - this.eye.x, center.z - this.eye.z),
      half + (d > radius ? Math.asin(radius / d) : Math.PI),
    ];
    for (const { sphere, cost } of this.apart) {
      const [at, wide] = span(sphere, this.away(sphere.center));
      arc(always, at - wide, at + wide, cost);
    }
    for (const { crop, cells: list, counts: cost, shadow } of this.rows) {
      for (const c of list) {
        const { sphere, count } = c;
        const d = this.away(sphere.center);
        if (shadow && this.close(crop, c) < LAMP_REACH)
          fixed += (this.lamp ? 2 : 1) * shadow * count;
        else if (shadow && this.casts(crop, c, false)) {
          const [from, to] = this.fan(c);
          arc(always, from - half, to + half, shadow * count);
        }
        const finest = this.level(crop, d, 1);
        if (d < (crop.from ?? 0) || finest < 0) continue;
        const [at, wide] = span(sphere, d);
        arc(always, at - wide, at + wide, cost[finest]! * count);
        // From one share to the next hardly any cell changes its model: only where it does counts.
        const split = (i: number, level: number, j: number, last: number): void => {
          if (level === last) return;
          if (j - i === 1)
            return arc(turns[j]!, at - wide, at + wide, (cost[last]! - cost[level]!) * count);
          const k = (i + j) >> 1;
          const middle = this.level(crop, d, SHARES[k]!);
          split(i, level, k, middle);
          split(k, middle, j, last);
        };
        split(0, finest, SHARES.length - 1, this.level(crop, d, SHARES.at(-1)!));
      }
    }
    const dearest = turns.map((t) => {
      let [sum, most] = [0, 0];
      for (let h = 0; h < HEADINGS; h++) most = Math.max(most, (sum += always[h]! += t[h]!));
      return most;
    });
    // What was to stay fine only gives way where nothing else is left and the picture would go over.
    const fits = SHARES.findIndex(
      (share, i) => fixed + dearest[i]! <= (share > LEAST + 0.001 ? this.limit : this.most),
    );
    return fits < 0 ? SHARES.at(-1)! : SHARES[fits]!;
  }

  private away(p: Vector3): number {
    const [x, z] = [p.x - this.eye.x, p.z - this.eye.z];
    // Not `hypot`: it is many times slower, and this runs for every cell in every picture.
    return Math.sqrt(x * x + z * z);
  }

  /** From the camera to the nearest thing of a cell that casts (m), about: a tower is tall, not wide. */
  private close({ cell }: Crop, { sphere, wide }: Cell): number {
    return this.away(sphere.center) - Math.min(sphere.radius, cell, wide);
  }

  /** Where a cell's shadow ends, level with its foot or a little below. */
  private tip({ sphere: { center }, high }: Cell, out: Vector3): Vector3 {
    return out
      .copy(center)
      .addScaledVector(this.sun, -(high + DIP) / this.sun.y)
      .setY(center.y - DIP);
  }

  /**
   * Whether the sun or moon throws a cell's shadow where it could show. It goes by where the shadow
   * falls, never by where the thing stands: under a low light a pine forty metres off still lays its
   * shadow at your feet. `seen` leaves out what falls outside the picture.
   */
  private casts(crop: Crop, c: Cell, seen: boolean): boolean {
    if (!(this.shadowReach > 0) || this.close(crop, c) >= (crop.castWithin ?? Infinity))
      return false;
    const { center } = c.sphere;
    const tip = this.tip(c, this.end);
    // The nearest spot of the strip from its foot to its shadow's end.
    const [dx, dz] = [tip.x - center.x, tip.z - center.z];
    const along = (this.eye.x - center.x) * dx + (this.eye.z - center.z) * dz;
    const t = Math.min(1, Math.max(0, along / (dx * dx + dz * dz || 1)));
    const [ox, oz] = [center.x + dx * t - this.eye.x, center.z + dz * t - this.eye.z];
    const reach = this.shadowReach + c.wide;
    if (ox * ox + oz * oz >= reach * reach) return false;
    if (!seen) return true;
    // Foot, top and shadow's end: nothing between them shows if one side of the view is past all.
    const top = this.top.copy(center).setY(center.y + c.high);
    for (const p of this.frustum.planes)
      if (
        p.distanceToPoint(center) < -c.wide &&
        p.distanceToPoint(top) < -c.wide &&
        p.distanceToPoint(tip) < -c.wide
      )
        return false;
    return true;
  }
  private readonly end = new Vector3();
  private readonly top = new Vector3();

  /** The headings between which a cell and its shadow lie. */
  private fan(c: Cell): [number, number] {
    const { center } = c.sphere;
    const tip = this.tip(c, this.end);
    const spot = ({ x, z }: Vector3): [number, number] => {
      const d = Math.hypot(x - this.eye.x, z - this.eye.z);
      return [
        Math.atan2(x - this.eye.x, z - this.eye.z),
        d > c.wide ? Math.asin(c.wide / d) : Math.PI,
      ];
    };
    const [a, wa] = spot(center);
    const [b, wb] = spot(tip);
    const turn = b - a - 2 * Math.PI * Math.round((b - a) / (2 * Math.PI));
    return [a + Math.min(-wa, turn - wb), a + Math.max(wa, turn + wb)];
  }

  /** How near (m) the first shadow is that its lists do not have as it is now. */
  private unthrown({ crop, cells: list, cast, nudged }: Row): number {
    let first = NOTHING;
    const steady = Math.min(LAMP_REACH, crop.castWithin ?? Infinity) - THIN;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      if (c.cast === cast[i] && !(nudged && c.cast)) continue;
      const d = this.close(crop, c);
      // One that only fades as the camera moves, or that shows no longer, can wait.
      if (c.cast !== cast[i]) first = Math.min(first, c.cast ? Math.max(0, d) : LATER);
      else if (d > steady) first = Math.min(first, LATER);
    }
    return first;
  }

  /**
   * Lists who casts. Only when that has changed: on a phone, copying and sending thousands of
   * places in every picture costs more than drawing them.
   */
  private shade(row: Row): readonly InstancedMesh[] {
    const { crop, cells: list, casters, cast } = row;
    row.nudged = false;
    list.forEach((c, i) => (cast[i] = c.cast));
    const before = row.thrown;
    const thrown: Cell[] = (row.thrown = []);
    let at = 0;
    let near = 0;
    let same = true;
    // First what a lamp reaches, so that a lamp's share is the front of the list.
    for (const lamp of [2, 1]) {
      list.forEach((c, i) => {
        if (cast[i] !== lamp) return;
        const d = this.close(crop, c);
        const shade = [there(d, crop.castWithin), there(d, LAMP_REACH), 0].map(Math.fround);
        same &&= before[thrown.length] === c;
        for (const m of casters) {
          // What stands where it stood in the last list is there already.
          if (!same) {
            const from = crop.matrices.subarray(c.start * PLACE, (c.start + c.count) * PLACE);
            m.instanceMatrix.array.set(from, at * PLACE);
            note(m.instanceMatrix, at, at + c.count);
          }
          // A stand-in has no colour to show: its place says how much of the shadow is there.
          for (let k = at; k < at + c.count; k++) write(m.instanceColor!, shade, k);
        }
        thrown.push(c);
        at += c.count;
      });
      if (lamp === 2) near = at;
    }
    for (const m of casters) {
      m.userData.casting = at;
      m.userData.near = near;
      m.visible = at > 0;
    }
    return casters;
  }

  /** Puts a crop's cells in order of distance, and with them what `fill` lists. */
  private sort(row: Row): void {
    row.from.copy(this.eye);
    const far = new Map(row.cells.map((c) => [c, this.away(c.sphere.center)]));
    row.order.sort((a, b) => far.get(a)! - far.get(b)!);
  }

  /** What `drawn` says of a cell: one that is dissolving is different in every picture. */
  private state(c: Cell): number {
    return c.shown === UNSEEN ? UNSEEN : c.done < 1 ? NEVER : c.shown;
  }

  /** How near (m) the first cell is that its lists do not have as it is now. */
  private unlisted({ cells: list, drawn, sorted }: Row): number {
    let first = sorted ? LATER : NOTHING;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]!;
      const now = this.state(c);
      if (now === drawn[i] && now !== NEVER) continue;
      // Of what is out of the picture nobody sees that it is still listed.
      first = Math.min(first, now === UNSEEN ? LATER : this.away(c.sphere.center));
    }
    return first;
  }

  /** Lists the models themselves, and says which lists there are. */
  private fill(row: Row): readonly InstancedMesh[] {
    const { cells: list, meshes, drawn, order, both } = row;
    row.sorted = false;
    list.forEach((c, i) => (drawn[i] = this.state(c)));
    for (const m of meshes) m.count = 0;
    // What stands where it stood in the last list is there already: only what follows is written.
    const before = row.listed;
    const listed = (row.listed = meshes.map((): Cell[] => []));
    const same = meshes.map(() => true);
    const put = (c: Cell, level: number, swap: number) => {
      const m = meshes[level];
      if (!m) return;
      same[level] &&= before[level]?.[listed[level]!.length] === c;
      if (!same[level]) {
        const { data } = m.instanceMatrix as unknown as InterleavedBufferAttribute;
        data.array.set(both.subarray(c.start * EACH, (c.start + c.count) * EACH), m.count * EACH);
        note(data, m.count, m.count + c.count);
      }
      write(m.geometry.getAttribute('aSwap') as BufferAttribute, swap, m.count, c.count);
      m.count += c.count;
      listed[level]!.push(c);
    };
    for (const c of order) {
      if (c.shown === UNSEEN) continue;
      // How far a change has come: 0 is whole, below it is on its way out, and one more stands for
      // what comes from nothing, or goes to it, with no other model to take its place.
      const share = Math.max(0.01, c.done);
      put(c, c.shown, c.done < 1 ? share + (c.old < 0 ? 1 : 0) : 0);
      if (c.done < 1) put(c, c.old, -share - (c.shown < 0 ? 1 : 0));
    }
    meshes.forEach((m, i) => {
      m.visible = m.count > 0;
      if (this.nearFirst && m.count > 0) {
        // Where the middle one stands: a list may reach from the feet to the far trees.
        const d = this.away(listed[i]![listed[i]!.length >> 1]!.sphere.center);
        m.renderOrder = BATCHES.filter((from) => d >= from).length;
      }
    });
    return meshes;
  }
}

/** Whether it is drawn with a material that leaves out what has gone, and has a part that does. */
function goes({ material, levels }: Crop): boolean {
  if (!material.userData.whole) return false;
  if (!(material as { map?: unknown }).map) return true;
  // Of leaves only cards go; tufts at a trunk's foot stay.
  const cards = levels[0]!.geometry.getAttribute('aCard');
  if (!cards) return false;
  for (let i = 0; i < cards.count; i++)
    if (cards.getY(i) !== STALK && (cards.getX(i) || cards.getY(i))) return true;
  return false;
}

/** How much is left of a shadow that is only cast within `reach`, at `d` metres. */
function there(d: number, reach = Infinity): number {
  return reach === Infinity ? 1 : Math.min(1, Math.max(0, (reach - d) / THIN));
}

/** Notes how high and wide what casts in each cell stands. */
function stand(list: readonly Cell[], crop: Crop, casters: readonly InstancedMesh[]): void {
  let [high, wide] = [0, 0];
  for (const { geometry } of casters) {
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    high = Math.max(high, max.y);
    wide = Math.max(wide, Math.hypot(Math.max(-min.x, max.x), Math.max(-min.z, max.z)));
  }
  const m = crop.matrices;
  for (const c of list)
    for (let k = c.start * 16; k < (c.start + c.count) * 16; k += 16) {
      const size = Math.hypot(m[k]!, m[k + 1]!, m[k + 2]!);
      const off = Math.hypot(m[k + 12]! - c.sphere.center.x, m[k + 14]! - c.sphere.center.z);
      c.high = Math.max(c.high, high * size + m[k + 13]! - c.sphere.center.y);
      c.wide = Math.max(c.wide, off + wide * size);
    }
}

/** Adds `cost` to the headings from `a` to `b`, in a list of how it changes between them. */
function arc(turns: Float64Array, a: number, b: number, cost: number): void {
  const first = Math.ceil((a / (2 * Math.PI)) * HEADINGS);
  const n = Math.floor((b / (2 * Math.PI)) * HEADINGS) - first + 1;
  if (n <= 0) return;
  if (n >= HEADINGS) return void (turns[0]! += cost);
  const from = ((first % HEADINGS) + HEADINGS) % HEADINGS;
  const to = from + n;
  turns[from]! += cost;
  if (to < HEADINGS) turns[to]! -= cost;
  else if (to > HEADINGS) {
    turns[0]! += cost;
    turns[to - HEADINGS]! -= cost;
  }
}

/** A geometry of its own over the same buffers. */
function shared(g: BufferGeometry): BufferGeometry {
  const out = new BufferGeometry();
  out.setIndex(g.getIndex());
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, a);
  return out;
}

/** One model's triangles. */
export function triangles(g: BufferGeometry): number {
  return (g.getIndex()?.count ?? g.getAttribute('position').count) / 3;
}

/** The instances (from, to) of each list that differ from what the graphics card has. */
type List = BufferAttribute | InterleavedBuffer;
const changes = new WeakMap<List, [from: number, to: number]>();
/** Writes `from` (numbers, or one number `many` times) at instance `at`, and notes what is new. */
function write(a: BufferAttribute, from: ArrayLike<number> | number, at: number, many = 1): void {
  const { array, itemSize } = a;
  const one = typeof from === 'number';
  const n = one ? many * itemSize : from.length;
  const start = at * itemSize;
  let first = -1;
  let last = -1;
  for (let i = 0; i < n; i++) {
    const v = one ? from : from[i]!;
    if (array[start + i] === v) continue;
    array[start + i] = v;
    if (first < 0) first = i;
    last = i;
  }
  if (first < 0) return;
  note(a, at + Math.floor(first / itemSize), at + Math.floor(last / itemSize) + 1);
}

/** Notes that the instances from `lo` to `hi` of a list are new. */
function note(a: List, lo: number, hi: number): void {
  const was = changes.get(a);
  if (was) [was[0], was[1]] = [Math.min(was[0], lo), Math.max(was[1], hi)];
  else changes.set(a, [lo, hi]);
}

/**
 * Hands on what was written since, and takes it off what may be sent. What the renderer has not
 * fetched yet stays asked for.
 */
function upload(m: InstancedMesh, left: { bytes: number; lists: number }): void {
  const { data } = m.instanceMatrix as unknown as Partial<InterleavedBufferAttribute>;
  const swap = m.geometry.getAttribute('aSwap') as BufferAttribute | undefined;
  for (const a of [...(data ? [data] : [m.instanceMatrix, m.instanceColor!]), swap]) {
    const change = a && changes.get(a);
    if (!change) continue;
    changes.delete(a);
    const size = 'stride' in a ? a.stride : a.itemSize;
    let [from, to] = [change[0] * size, change[1] * size];
    left.bytes -= (to - from) * a.array.BYTES_PER_ELEMENT;
    left.lists--;
    for (const { start, count } of a.updateRanges)
      [from, to] = [Math.min(from, start), Math.max(to, start + count)];
    a.clearUpdateRanges();
    a.addUpdateRange(from, to - from);
    a.needsUpdate = true;
  }
}
