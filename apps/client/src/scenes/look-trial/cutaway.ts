import {
  BufferAttribute,
  BufferGeometry,
  type Camera,
  Color,
  InstancedMesh,
  type PerspectiveCamera,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import {
  type BuildingPlan,
  DOOR,
  drawnUp,
  reeledIn,
  hung,
  narrowed,
  type Room,
  type Solid,
  underRoof,
} from './building';
import { standIn } from './furnish';
import { SHELL_UV } from './material';
import {
  type Face,
  leaves,
  LENS,
  lies,
  type P3,
  reaches,
  setBack,
  shell,
  type Side,
} from './shell';

/** Furniture as high as this (m) can stand between the camera and the player's chest. */
const TALL = 1.2;
/** It goes when the line to them is this near it (m), and comes back once it is this much further. */
const HIDES = 0.25;
const SLACK = 0.2;
/** What lies wholly this far outside a wall's middle, or further, is on its other side (m). */
const WALL = 0.13;
/** This near the roof the lens would see into it (m). */
const ROOF = 0.1;
/** The picture starts this far behind whoever it follows, while they are in the doorway (m). */
const BACK = 0.55;
/** Right before the lens is this far from it (m): past where nothing is drawn. */
const LENS_OFF = 0.12;
/** So far past the middle of an outer wall they stand on the floor still (m). */
const STEP = 0.1;

/** Who walks up to a doorway is in the next room from this near it (m), ... */
const NEAR = 0.5;
/** ... at this speed towards it (m/s). */
const WALKS = 0.3;
/** ... as long as no wall of that room's comes this near the line to them (m), ... */
const HID = 0.2;
/** ... and again once none is within this. */
const SEEN = 0.35;
/** The old room opens from the doorway to the picture's edges in this time (s). */
const OPENS = 0.35;
/** And then the wood before the new one goes, from the camera on (s). */
const SWEEPS = 0.3;
/** What is nearer than this much of the way to where the picture starts is out of it anyway. */
const BELOW = 0.4;
/** Longer than this between two pictures (s), or a clock set back, and it is simply there. */
const GAP = 0.5;

type Spot = { x: number; y: number; z: number };
type Extent = readonly (readonly [number, number])[];
const extent = ({ points }: Solid): Extent =>
  [0, 1, 2].map((k) => {
    const along = points.filter((_, i) => i % 3 === k);
    return [Math.min(...along), Math.max(...along)] as const;
  });

/** Whether the line between two spots comes within `off` of a box. */
function crosses(box: Extent, a: Spot, b: Spot, off: number): boolean {
  let [first, last] = [0, 1];
  for (const [i, k] of (['x', 'y', 'z'] as const).entries()) {
    const [lo, hi] = [box[i]![0] - off, box[i]![1] + off];
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-9) {
      if (a[k] < lo || a[k] > hi) return false;
      continue;
    }
    const [s, t] = [(lo - a[k]) / d, (hi - a[k]) / d];
    first = Math.max(first, Math.min(s, t));
    last = Math.min(last, Math.max(s, t));
  }
  return first < last;
}

/** Level, in the building's own axes: kept is where nx·x + nz·z >= d. */
export interface Plane {
  nx: number;
  nz: number;
  d: number;
}
export interface View {
  /** The sides of the room the camera is outside of, or as good as. */
  past: ReadonlySet<string>;
  /** Those with the wood behind them. */
  open: readonly Side[];
  /** The half of the roof it is above: 1 or -1, or 0. */
  above: number;
  /** Which of the solids are drawn. */
  drawn: boolean[];
  /** And which are not only because they stand between the camera and the player. */
  inWay: ReadonlySet<number>;
  /** The picture starts behind this, or right at the lens. */
  from: Plane | null;
  /** And what goes on beyond the building is drawn at this: there, or the inside of its walls. */
  wall: number;
}

/**
 * What of a building is left out of the picture so that its walls never stand between the camera and
 * the player (#485). The camera keeps its distance and stands outside the room if it has to: each
 * wall it is outside of is not drawn, nor what is beyond that wall, nor a roof it is above. A wall
 * goes or comes as the camera passes through it, seen along itself: there is nothing to see of that.
 * Everything is in the building's own axes.
 */
export class Sight {
  readonly plan: BuildingPlan;
  private readonly solids: readonly Solid[];
  private readonly boxes: readonly Extent[];
  private readonly away: boolean[];
  /** The furniture that can stand in the way. */
  readonly tall: ReadonlySet<number>;
  private readonly hull: { x: number; z: number };
  /** From the middle of an outer wall to its inside. */
  private readonly thick: number;
  constructor(plan: BuildingPlan, solids: readonly Solid[]) {
    this.plan = plan;
    this.solids = solids;
    this.boxes = solids.map(extent);
    this.away = solids.map(() => false);
    this.tall = new Set(
      [...solids.keys()].filter((i) => {
        const { kind } = solids[i]!;
        return (kind === 'furniture' || kind === 'curtain') && this.boxes[i]![1]![1] >= TALL;
      }),
    );
    this.thick = Math.max(...plan.walls.map((w) => w.t)) / 2;
    const ends = plan.walls.flatMap((w) => [w.from, w.to]);
    this.hull = {
      x: Math.max(...ends.map((e) => Math.abs(e[0]))),
      z: Math.max(...ends.map((e) => Math.abs(e[1]))),
    };
  }

  /** The corners of the box round a solid. */
  corners(i: number): P3[] {
    const [x, y, z] = this.boxes[i]!;
    return x!.flatMap((a) => y!.flatMap((b) => z!.map((c): P3 => [a, b, c])));
  }

  roomAt(p: { x: number; z: number }): number {
    return this.plan.rooms.findIndex(
      (r) => Math.abs(p.x - r.x) <= r.hx && Math.abs(p.z - r.z) <= r.hz,
    );
  }

  /** `at`: the room shown, or -1; `chest`: the middle of the player; `eye`: the camera. */
  view(at: number, chest: Spot, eye: Spot): View {
    const room = this.plan.rooms[at];
    if (!room) return this.outside(chest, eye);
    const { x, z } = this.hull;
    const sides = [
      [1, 0, room.x + room.hx, 'x+'],
      [-1, 0, room.hx - room.x, 'x-'],
      [0, 1, room.z + room.hz, 'z+'],
      [0, -1, room.hz - room.z, 'z-'],
    ] as const;
    const past = sides.filter(([a, b, k]) => a * eye.x + b * eye.z > k - LENS);
    const open = past.filter(([a, b, k]) => k > Math.abs(a) * x + Math.abs(b) * z - 1e-6);
    const top = underRoof(this.plan, 0);
    const slope = top - underRoof(this.plan, 1);
    const half = eye.z > 0 ? 1 : -1;
    const above = eye.y > top - slope * Math.abs(eye.z) - ROOF ? half : 0;
    const inWay = new Set<number>();
    const drawn = this.solids.map(({ kind, half: of, wall: on, out }, i) => {
      const box = this.boxes[i]!;
      // The next room's floor stays, and a step outside goes with the ground round it: where the
      // picture starts. Gone before, the ground under it lay bare.
      if (kind === 'floor') return true;
      // Behind a wall that stands, or gone with it. Drawn, a face of it seen edge on would come through
      // the wall as a line: so steep, its depth is off by more than the wall is thick.
      if (out) return false;
      if (of && above === of) return false;
      // The roof is one over all rooms, but what hangs under it in the next one goes with the wall.
      if (kind === 'roof') return true;
      if (on) {
        // Only a wall across the same way: one in the middle of the house would take all others along.
        const gone = past.some(([a, b, k]) => {
          const way = on[0] === 'x' ? a : b;
          return way !== 0 && way * on[1] > k - 1e-6;
        });
        if (gone) return false;
      }
      // Wholly on the camera's side of a wall that is not there.
      if (past.some(([a, b, k]) => nearest(box, a, b) > k - WALL)) return false;
      if (!this.tall.has(i) || this.clear(i, chest, eye)) return true;
      inWay.add(i);
      return false;
    });
    // The picture starts at the open side; at a corner at a plane between both, the more like one
    // the further out of that the camera is.
    let [nx, nz] = [0, 0];
    for (const [a, b, k] of open) {
      const out = Math.max(0, a * eye.x + b * eye.z - k);
      nx -= a * out;
      nz -= b * out;
    }
    const long = Math.hypot(nx, nz);
    const rest = {
      drawn,
      inWay,
      past: new Set(past.map((s) => s[3])),
      open: open.map(([a, b, k]): Side => [a, b, k - this.thick]),
      above,
    };
    if (long < 1e-6) return { ...rest, from: null, wall: 0 };
    [nx, nz] = [nx / long, nz / long];
    // At the inside of the wall, or behind who is still in the doorway.
    const wall = -Math.abs(nx) * (x - this.thick) - Math.abs(nz) * (z - this.thick);
    const d = Math.min(wall, nx * chest.x + nz * chest.z - BACK);
    // Who is on the floor already has it under them as far as the picture goes behind them.
    const on = Math.abs(chest.x) < x + STEP && Math.abs(chest.z) < z + STEP;
    return {
      ...rest,
      open: on
        ? rest.open.map(([a, b, k]): Side => [a, b, Math.max(k, a * chest.x + b * chest.z + BACK)])
        : rest.open,
      wall: on ? d : wall,
      from: nx * eye.x + nz * eye.z < d ? { nx, nz, d } : null,
    };
  }

  /**
   * What shows of a room beyond what is built, from there. `looks`: the way the camera looks, if
   * the picture starts right at the lens although there is wood round it.
   */
  beyond(at: number, view: View, eye: Spot, looks: P3 | null = null, chest = eye): Face[] {
    const room = this.plan.rooms[at];
    if (!room) return [];
    return [
      ...leaves(this.plan, room, eye, chest, view.past, this.hull),
      ...this.goesOn(room, view, eye, looks),
    ];
  }
  private goesOn(room: Room, view: View, eye: Spot, looks: P3 | null): Face[] {
    if (!view.past.size && !view.above) return [];
    const faces = shell(this.plan, room, eye, view.past, view.above, this.hull);
    if (looks && view.open.length) {
      const d = looks[0] * eye.x + looks[1] * eye.y + looks[2] * eye.z + LENS_OFF;
      return setBack(faces, eye, { n: looks, d }, view.open);
    }
    if (!view.from) return faces;
    const { nx, nz } = view.from;
    const before: Side = [-nx, -nz, -view.wall];
    return setBack(faces, eye, { n: [nx, 0, nz], d: view.wall }, [before, ...view.open]);
  }

  /** Whether a wall would stand before the player, or as good as, with that room shown. */
  hidden(at: number, chest: Spot, eye: Spot, off: number): boolean {
    const { drawn } = this.view(at, chest, eye);
    return this.solids.some(
      ({ kind }, i) =>
        (kind === 'wall' || kind === 'inner') &&
        drawn[i]! &&
        crosses(this.boxes[i]!, chest, eye, off),
    );
  }

  /** The doorway someone is in or right at, if any: which, and how far through it they are (m). */
  doorway(p: {
    x: number;
    z: number;
  }): { i: number; into: number; away: readonly [number, number] } | null {
    for (const [i, d] of this.plan.doorways.entries()) {
      const room = this.plan.rooms.find((r) => r.id === d.rooms[0])!;
      // Its wall runs along x if it is on the room's front or back.
      const turn = Math.abs(Math.abs(d.z - room.z) - room.hz) < 1e-6;
      const s = Math.sign(turn ? d.z - room.z : d.x - room.x);
      const away = turn ? ([0, s] as const) : ([s, 0] as const);
      const [along, across] = turn ? [p.z - d.z, p.x - d.x] : [p.x - d.x, p.z - d.z];
      if (Math.abs(across) < DOOR.w / 2 && Math.abs(along) < NEAR)
        return { i, into: along * s, away };
    }
    return null;
  }

  private clear(i: number, chest: Spot, eye: Spot): boolean {
    this.away[i] = crosses(this.boxes[i]!, chest, eye, HIDES + (this.away[i] ? SLACK : 0));
    return !this.away[i];
  }

  /** From outside: all of it goes if the camera looks at the player through it. */
  private outside(chest: Spot, eye: Spot): View {
    const { x, z } = this.hull;
    const top = underRoof(this.plan, 0);
    const whole: Extent = [
      [-x, x],
      [0, top],
      [-z, z],
    ];
    const within = (p: Spot) => Math.abs(p.x) < x && Math.abs(p.z) < z;
    const clear = within(chest) ? !within(eye) : !crosses(whole, chest, eye, this.thick);
    return {
      drawn: this.solids.map(({ kind }) => clear || kind === 'floor'),
      inWay: new Set(),
      from: null,
      wall: 0,
      past: new Set(),
      open: [],
      above: 0,
    };
  }
}
/** The least a box reaches along a level direction. */
const nearest = (box: Extent, a: number, b: number) =>
  Math.min(a * box[0]![0], a * box[0]![1]) + Math.min(b * box[2]![0], b * box[2]![1]);

const plane = new Vector4();
const corner = new Vector4();
/**
 * Starts the picture at a plane (in view space, kept where it is positive) in place of the near
 * one: what lies before it is not drawn at all, at no cost for anything that is (Lengyel, "Oblique
 * View Frustum Depth Projection and Clipping"). Only depths change, nothing moves in the picture.
 */
export function startAt(camera: PerspectiveCamera, p: Vector4): void {
  const m = camera.projectionMatrix.elements;
  corner.set(
    (Math.sign(p.x) + m[8]!) / m[0]!,
    (Math.sign(p.y) + m[9]!) / m[5]!,
    -1,
    (1 + m[10]!) / m[14]!,
  );
  const k = 2 / p.dot(corner);
  m[2] = p.x * k;
  m[6] = p.y * k;
  m[10] = p.z * k + 1;
  m[14] = p.w * k;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

/** Corners there is room for in what shows beyond the built. */
const MOST = 900;
const tint = new Color();
function fill(g: BufferGeometry, faces: readonly Face[], eye: Spot, room: number): void {
  const [at, n, c, card] = (['position', 'normal', 'color', 'aCard'] as const).map(
    (k) => g.getAttribute(k) as BufferAttribute,
  );
  let v = 0;
  for (const f of faces) {
    const { made, color } = standIn(f.kind, room);
    tint.copy(color);
    const plane = f.to ?? lies(f.n, f.at);
    // The far side of a rafter: set back, nothing would hide it.
    if (f.kind === 'trim' && f.n[0] * eye.x + f.n[1] * eye.y + f.n[2] * eye.z < plane) continue;
    const [a, b, e] = [f.at[0]!, f.at[1]!, f.at[2]!];
    const [p, q] = [0, 1, 2]
      .map((k) => [b[k]! - a[k]!, e[k]! - a[k]!])
      .reduce<number[][]>(
        (m, [s, t]) => [
          [...m[0]!, s!],
          [...m[1]!, t!],
        ],
        [[], []],
      ) as [number[], number[]];
    // Turned to the eye: set back, a piece no longer lies square to its own normal.
    const up =
      (eye.x - a[0]) * (p[1]! * q[2]! - p[2]! * q[1]!) +
      (eye.y - a[1]) * (p[2]! * q[0]! - p[0]! * q[2]!) +
      (eye.z - a[2]) * (p[0]! * q[1]! - p[1]! * q[0]!);
    for (let i = 2; i < f.at.length && v + 3 <= MOST; i++)
      for (const o of up > 0 ? [0, i - 1, i] : [0, i, i - 1]) {
        at!.setXYZ(v, ...f.at[o]!);
        n!.setXYZ(v, ...f.n);
        card!.setXY(v, made, plane);
        c!.setXYZ(v++, tint.r, tint.g, tint.b);
      }
  }
  g.setDrawRange(0, v);
  at!.needsUpdate = n!.needsUpdate = c!.needsUpdate = card!.needsUpdate = true;
}

/** Left, right, foot and top, as shares of the picture. */
type Frame = readonly [number, number, number, number];
/** What is open of the picture once `share` of the time is over: from the doorway's outline to all. */
export function frame([l, r, foot, top]: Frame, share: number): Frame {
  const rest = 1 - share * share * (3 - 2 * share);
  return [l * rest, 1 - (1 - r) * rest, foot * rest, 1 - (1 - top) * rest];
}

/**
 * What still shows of a thing that goes out of the way, from left to right: it goes from the side of
 * the player on. `l`, `r`: its own sides; `at`: the player; all as shares of the picture.
 */
export function goes(l: number, r: number, at: number, share: number): readonly [number, number] {
  const gone = share * share * (3 - 2 * share) * (r - l);
  return l + r > at * 2 ? [l + gone, r] : [l, r - gone];
}
/** A piece of furniture in the way: how far it has gone (0 to 1) and what shows of it. */
interface Going {
  share: number;
  mesh: InstancedMesh;
  shows: Frame;
}

/** A rafter as built: its corners in the mesh, and how far it is drawn up now. */
interface Rafter {
  x: number;
  first: number;
  at: Float32Array;
  up: number;
  /** Or not a rafter but something on a rope, and how low that hangs. */
  rope?: { hangs: NonNullable<Solid['hangs']>; end: number };
}

/** Which part of the picture something is drawn in. */
type Part = Going | 'all' | 'left' | 'right' | 'over' | 'under' | 'between';
/** Round what opens. */
const ROUND = ['left', 'right', 'over', 'under'] as const;
const box4 = new Vector4();
const point = new Vector3();
const size = new Vector2();
const UNTINTED = new Color(1, 1, 1);

/**
 * A building as drawn. Its solids are one mesh, from which the ones in the way are left out. When
 * whoever it follows goes through a doorway, the room they come from opens from that doorway to all
 * sides: for a moment there is a frame in the picture, in it one sees the new room as it will be and
 * round it the old one. Each is drawn in its own part of the picture only
 * (scissors), so no material knows about it.
 */
export class Cutaway {
  readonly sight: Sight;
  private readonly ends: readonly number[];
  private readonly at: { x: number; y: number; z: number; c: number; s: number };
  private was = '';
  /** Where the solids in both pictures end, in the old one only, in the new one only. */
  private readonly stops = [0, 0, 0];
  private readonly meshes: { mesh: InstancedMesh; part: Part }[] = [];
  private readonly index: BufferAttribute;
  /** The index as it was: each solid's own triangles in turn. */
  private readonly whole: ArrayLike<number>;
  /** What shows beyond the built, of the old room and the new one. */
  private readonly beyond: readonly BufferGeometry[];
  /** Which sides of the room shown go on past their walls: x-, x+, z-, z+ (`houseMaterial`). */
  goesOn: Vector4 | null = null;
  private readonly going = new Map<number, Going>();
  /** Where each solid's corners are in the index now. */
  private readonly starts: number[];
  private readonly rafters: Rafter[] = [];
  private bent = false;
  private room = -1;
  /** The room they come from and the doorway, while it opens: how far it has (0 to 1). */
  private old: { room: number; door: number; share: number } | null = null;
  private sweep = 0;
  private last = Number.NEGATIVE_INFINITY;
  private readonly before = { x: 0, z: 0 };
  /** The frame: left, right, its foot and its top, as shares of the picture. */
  private edges: Frame = [0, 1, 0, 1];

  /** `parts`: each solid's own shape, merged into `mesh` in the same order and indexed. */
  constructor(
    plan: BuildingPlan,
    solids: readonly Solid[],
    parts: readonly BufferGeometry[],
    mesh: InstancedMesh,
    at: { x: number; y: number; z: number; yaw: number },
  ) {
    this.sight = new Sight(plan, solids);
    let end = 0;
    this.ends = parts.map((g) => (end += (g.getIndex() ?? g.getAttribute('position')).count));
    this.starts = this.ends.map(() => 0);
    let first = 0;
    for (const [i, g] of parts.entries()) {
      const { array, count } = g.getAttribute('position');
      const x = solids[i]!.rafter;
      const { hangs } = solids[i]!;
      if (x !== undefined) this.rafters.push({ x, first, at: Float32Array.from(array), up: 0 });
      else if (hangs) {
        const end = Math.min(...array.filter((_, k) => k % 3 === 1));
        this.rafters.push({
          x: hangs[0],
          first,
          at: Float32Array.from(array),
          up: 0,
          rope: { hangs, end },
        });
      }
      first += count;
    }
    this.at = { ...at, c: Math.cos(at.yaw), s: Math.sin(at.yaw) };
    this.index = mesh.geometry.getIndex()!;
    this.whole = this.index.array.slice();
    const { geometry } = mesh;
    // Its shadow stays whole: the wall is still there.
    mesh.onBeforeShadow = () => geometry.setDrawRange(0, this.index.count);
    this.draws(mesh, 'all', () => geometry.setDrawRange(0, this.stops[0]!));
    const again = (g: BufferGeometry, part: Part, range?: () => void) => {
      const m = new InstancedMesh(g, mesh.material, 1);
      m.setColorAt(0, UNTINTED);
      m.boundingSphere = mesh.boundingSphere;
      m.receiveShadow = true;
      m.frustumCulled = false;
      mesh.add(m);
      this.draws(m, part, range);
      return m;
    };
    const [both, old, now] = [0, 1, 2];
    const went = () =>
      geometry.setDrawRange(this.stops[both]!, this.stops[old]! - this.stops[both]!);
    for (const part of ROUND) again(geometry, part, went);
    again(geometry, 'between', () =>
      geometry.setDrawRange(this.stops[old]!, this.stops[now]! - this.stops[old]!),
    );
    this.beyond = [0, 1].map(() => {
      const g = new BufferGeometry();
      for (const [name, a] of Object.entries(geometry.attributes)) {
        const of = name === 'uv' ? SHELL_UV : (a as BufferAttribute).array[0]!;
        const like = new Float32Array(MOST * a.itemSize).fill(of);
        g.setAttribute(name, new BufferAttribute(like, a.itemSize));
      }
      g.setDrawRange(0, 0);
      return g;
    });
    for (const part of ROUND) again(this.beyond[0]!, part);
    again(this.beyond[1]!, 'between');
    for (const i of this.sight.tall) {
      const one: Going = { share: -1, mesh, shows: [0, 1, 0, 1] };
      const long = this.ends[i]! - (this.ends[i - 1] ?? 0);
      one.mesh = again(geometry, one, () => geometry.setDrawRange(this.starts[i]!, long));
      this.going.set(i, one);
    }
  }

  private draws(mesh: InstancedMesh, part: Part, range?: () => void): void {
    this.meshes.push({ mesh, part });
    mesh.onBeforeRender = (renderer) => {
      range?.();
      const own = typeof part === 'object';
      if (part === 'all' || (!own && !this.old)) return;
      const to = renderer.getRenderTarget();
      const { width, height } = to ?? renderer.getDrawingBufferSize(size);
      const [l, r, b, t] = (own ? part.shows : this.edges).map((e, i) =>
        Math.round(e * (i < 2 ? width : height)),
      ) as [number, number, number, number];
      const [x0, x1] = part === 'left' ? [0, l] : part === 'right' ? [r, width] : [l, r];
      const [y0, y1] =
        part === 'over'
          ? [t, height]
          : part === 'under'
            ? [0, b]
            : part === 'between' || own
              ? [b, t]
              : [0, height];
      renderer.state.setScissorTest(true);
      renderer.state.scissor(box4.set(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0)));
    };
    mesh.onAfterRender = (renderer) => renderer.state.setScissorTest(false);
  }

  /** How high its floor is, in the world. */
  get floor(): number {
    return this.at.y + this.sight.plan.floor;
  }

  /** Which of its rooms the picture shows, or -1. */
  get shown(): number {
    return this.room;
  }

  /** Whether a spot is in one of its rooms. */
  holds(x: number, z: number): boolean {
    return this.sight.roomAt(this.own({ x, y: 0, z })) >= 0;
  }

  /** Whether its walls are between two spots: in two rooms, or one of them outside. */
  parts(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
    const room = ({ x, z }: { x: number; z: number }) =>
      this.sight.roomAt(this.own({ x, y: 0, z }));
    return room(a) !== room(b);
  }

  private own(p: Spot): Spot {
    const { x, y, z, c, s } = this.at;
    const [dx, dz] = [p.x - x, p.z - z];
    return { x: dx * c - dz * s, y: p.y - y, z: dx * s + dz * c };
  }

  /** The room to show: the one they are in, or about to be. */
  private enters(chest: Spot, eye: Spot, passed: number): { room: number; door: number } {
    const room = this.sight.roomAt(chest);
    const door = this.sight.doorway(chest);
    if (!door) return { room, door: -1 };
    const { rooms } = this.sight.plan.doorways[door.i]!;
    const [inner, outer] = rooms.map((id) => this.sight.plan.rooms.findIndex((r) => r.id === id));
    const speed =
      ((chest.x - this.before.x) * door.away[0] + (chest.z - this.before.z) * door.away[1]) /
      passed;
    const to = Math.abs(speed) > WALKS ? (speed > 0 ? outer! : inner!) : this.room;
    if (to === room || (to !== inner && to !== outer)) return { room, door: door.i };
    // Stopped beside the doorway, or the camera gone round meanwhile: they are not through it yet,
    // and the wall between would hide them.
    const hid = this.sight.hidden(to, chest, eye, to === this.room ? HID : SEEN);
    return { room: hid ? room : to, door: door.i };
  }

  /** Rafters near the lens go up into the boards (`drawnUp`). `eye`: nobody's, and all hang again. */
  private tuck(eye: Spot | null): void {
    const { plan } = this.sight;
    const { geometry } = this.meshes[0]!.mesh;
    const to = geometry.getAttribute('position') as BufferAttribute;
    for (const r of this.rafters) {
      let up = 0;
      if (eye) up = r.rope ? reeledIn(r.rope.hangs, r.rope.end, eye) : drawnUp(plan, r.x, eye);
      if (up === r.up) continue;
      r.up = up;
      for (let k = 0; k < r.at.length; k += 3) {
        const [x, y, z] = [r.at[k]!, r.at[k + 1]!, r.at[k + 2]!];
        const roof = underRoof(plan, z);
        to.setXYZ(r.first + k / 3, r.x + (x - r.x) * narrowed(up), roof - (roof - y) * hung(up), z);
      }
      to.addUpdateRange(r.first * 3, r.at.length);
      to.needsUpdate = true;
    }
  }

  /** Once the camera stands where it will. `chest`: whom it follows, or nobody; `now`: seconds. */
  update(camera: Camera, follows: Spot | null, now: number): void {
    const lens = camera as PerspectiveCamera;
    if (this.bent) lens.updateProjectionMatrix();
    this.bent = false;
    const passed = now - this.last;
    const on = passed >= 0 && passed < GAP;
    this.last = now;
    if (!follows) {
      this.tuck(null);
      this.room = -1;
      this.old = null;
      this.sweep = 0;
      for (const g of this.going.values()) g.share = -1;
      this.draw(
        null,
        this.ends.map(() => true),
      );
      for (const g of this.beyond) g.setDrawRange(0, 0);
      this.show();
      return;
    }
    const [chest, eye] = [this.own(follows), this.own(camera.position)];
    this.tuck(eye);
    if (!on) {
      this.room = this.sight.roomAt(chest);
      this.old = null;
      this.sweep = 1;
    } else if (passed > 0) this.opens(chest, eye, passed);
    this.before.x = chest.x;
    this.before.z = chest.z;

    const view = this.sight.view(this.room, chest, eye);
    const old = this.old && this.sight.view(this.old.room, chest, eye);
    const on4 = ['x-', 'x+', 'z-', 'z+'].map((k) => (view.past.has(k) ? 1 : 0));
    this.goesOn?.set(...(on4 as [number, number, number, number]));
    if (this.old) this.slide(lens, this.old);
    this.clears(lens, chest, view, old, on ? passed / OPENS : 1);
    this.draw(old && old.drawn, view.drawn);
    const [looks, corners] = this.looks(lens);
    // A plane some lines of sight never get to would leave them empty, and there is one for both.
    const bare = [view, old].some((v) => v?.open.length && !(v.from && reaches(v.from, corners)));
    const at = bare ? looks : null;
    fill(
      this.beyond[1]!,
      this.sight.beyond(this.room, view, eye, at, chest),
      eye,
      Math.max(0, this.room),
    );
    if (this.old && old) {
      fill(
        this.beyond[0]!,
        this.sight.beyond(this.old.room, old, eye, at, chest),
        eye,
        Math.max(0, this.old.room),
      );
    }
    this.show();
    // From the wood in, it goes bit by bit. Where the room has hidden it already, at once.
    if (this.room < 0 || this.old?.room === -1) this.sweep = 0;
    else if (bare) this.sweep = 1;
    else if (on) this.sweep = Math.min(1, this.sweep + passed / SWEEPS);
    if (this.sweep > 0 && !bare && view.from) this.start(lens, view.from);
  }

  /** The way the camera looks and the four corners of its picture, in the building's own axes. */
  private looks(camera: PerspectiveCamera): [P3, P3[]] {
    const { c, s } = this.at;
    const way = (x: number, y: number): P3 => {
      point.set(x, y, 0.5).applyMatrix4(camera.projectionMatrixInverse);
      const { x: a, y: b, z: d } = point.normalize().transformDirection(camera.matrixWorld);
      return [a * c - d * s, b, a * s + d * c];
    };
    camera.updateMatrixWorld();
    const corners = [-1, 1].flatMap((x) => [way(x, -1), way(x, 1)]);
    return [way(0, 0), corners];
  }

  private opens(chest: Spot, eye: Spot, passed: number): void {
    const { room, door } = this.enters(chest, eye, passed);
    if (room !== this.room) {
      // Back where they came from: it closes again.
      if (this.old?.room === room)
        this.old = { room: this.room, door: this.old.door, share: 1 - this.old.share };
      else this.old = door < 0 ? null : { room: this.room, door, share: 0 };
      this.room = room;
    }
    if (this.old && (this.old.share += passed / OPENS) >= 1) this.old = null;
  }

  /** Furniture that comes into the way goes bit by bit, and comes back so. */
  private clears(
    camera: PerspectiveCamera,
    chest: Spot,
    view: View,
    old: View | null,
    step: number,
  ): void {
    for (const [i, g] of this.going) {
      const way = view.inWay.has(i);
      const now = way || view.drawn[i]!;
      const before = old && (old.inWay.has(i) || old.drawn[i]!);
      // What was not in the picture, or is in that of the room they leave only, has nowhere to go from.
      if (!now) g.share = -1;
      else if (g.share < 0) g.share = way ? 1 : 0;
      else g.share = Math.max(0, Math.min(1, g.share + (way ? step : -step)));
      g.mesh.visible = g.share > 0 && g.share < 1;
      if (now) view.drawn[i] = g.share === 0;
      if (old && before && now) old.drawn[i] = g.share === 0;
      if (!g.mesh.visible) continue;
      const along = this.sight.corners(i).map((p) => this.seen(camera, p)[0]);
      const at = this.seen(camera, [chest.x, chest.y, chest.z])[0];
      const [l, r] = goes(Math.min(...along), Math.max(...along), at, g.share);
      // In the next room only, it is in the frame that opens.
      const [x0, x1, y0, y1] = old && !before ? this.edges : ([0, 1, 0, 1] as const);
      g.shows = [Math.max(l, x0), Math.min(r, x1), y0, y1];
    }
  }

  /** Where in the picture a spot in the building is, both ways from 0 to 1. */
  private seen(camera: PerspectiveCamera, [u, high, v]: P3): [number, number] {
    const { x, y, z, c, s } = this.at;
    point.set(x + u * c + v * s, y + high, z - u * s + v * c);
    point.applyMatrix4(camera.matrixWorldInverse);
    // Beside or behind the camera: at that edge of the picture.
    if (point.z > -camera.near) return [point.x > 0 ? 1 : 0, point.y > 0 ? 1 : 0];
    point.applyMatrix4(camera.projectionMatrix);
    const share = (p: number) => Math.max(0, Math.min(1, 0.5 + p / 2));
    return [share(point.x), share(point.y)];
  }

  /** Where the frame is: from the doorway's own to the picture's. */
  private slide(camera: PerspectiveCamera, { door, share }: { door: number; share: number }): void {
    const d = this.sight.plan.doorways[door]!;
    const along = this.sight.doorway(d)!.away[0] === 0;
    camera.updateMatrixWorld();
    const { floor } = this.sight.plan;
    const seen = (e: number, high: number) => {
      const off = (e * DOOR.w) / 2;
      return this.seen(camera, [d.x + (along ? off : 0), floor + high, d.z + (along ? 0 : off)]);
    };
    const sides = [-1, 1].map((e) => seen(e, DOOR.top / 2)[0]);
    const foot = Math.min(...[-1, 1].map((e) => seen(e, 0)[1]));
    const top = Math.max(...[-1, 1].map((e) => seen(e, DOOR.top)[1]));
    this.edges = frame([Math.min(...sides), Math.max(...sides), foot, top], share);
  }

  private show(): void {
    for (const { mesh, part } of this.meshes)
      if (typeof part !== 'object')
        mesh.visible =
          part === 'all' || !!this.old || (part === 'between' && mesh.geometry === this.beyond[1]);
  }

  private start(camera: PerspectiveCamera, { nx, nz, d }: Plane): void {
    const { x, z, c, s } = this.at;
    // Back to the world, and from there to what the camera sees.
    const [wx, wz] = [nx * c + nz * s, nz * c - nx * s];
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    // Evenly as seen on the ground before the camera, not by the metre: by the metre most of it went
    // in the last picture.
    const share = BELOW / (1 - (1 - BELOW) * this.sweep);
    const off = share * (wx * (camera.position.x - x) + wz * (camera.position.z - z) - d);
    // It has to be before the lens by more than what is never drawn there anyway.
    if (-off < camera.near * 2) return;
    plane.set(wx * e[0]! + wz * e[2]!, wx * e[4]! + wz * e[6]!, wx * e[8]! + wz * e[10]!, off);
    startAt(camera, plane);
    this.bent = true;
  }

  private draw(old: readonly boolean[] | null, drawn: readonly boolean[]): void {
    const kinds = drawn.map((d, i) => (!old || old[i] === d ? (d ? 0 : 3) : d ? 2 : 1));
    const key = kinds.join('');
    if (key === this.was) return;
    this.was = key;
    let n = 0;
    for (let k = 0; k < 4; k++) {
      kinds.forEach((kind, i) => {
        if (kind !== k) return;
        this.starts[i] = n;
        for (let v = this.ends[i - 1] ?? 0; v < this.ends[i]!; v++)
          this.index.setX(n++, this.whole[v]!);
      });
      if (k < 3) this.stops[k] = n;
    }
    this.index.needsUpdate = true;
  }
}
