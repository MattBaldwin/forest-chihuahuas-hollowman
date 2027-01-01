import {
  type BufferGeometry,
  type Camera,
  type InstancedMesh,
  type PerspectiveCamera,
  Vector4,
} from 'three';
import { type BuildingPlan, ROUND, type Solid, underRoof } from './building';

/** Furniture as high as this (m) can stand between the camera and the player's chest. */
const TALL = 1.2;
/** It goes when the line to them is this near it (m), and comes back once it is this much further. */
const HIDES = 0.25;
const SLACK = 0.2;
/** What lies wholly this far outside a wall's middle, or further, is on its other side (m). */
const WALL = 0.13;
/** How far outside a wall's middle the picture starts there (m): right behind the dark round it. */
const EDGE = ROUND + 0.02;
/** This near a wall the lens would see into it: it goes, and nobody sees, as it is behind (m). */
const LENS = 0.3;
/** And this near the roof (m). */
const ROOF = 0.1;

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
  /** Which of the solids are drawn. */
  drawn: boolean[];
  /** The picture starts behind this, or right at the lens. */
  from: Plane | null;
}

/**
 * What of a building is left out of the picture so that its walls never stand between the camera and
 * the player (#485). The camera keeps its distance and stands outside the room if it has to: each
 * wall it is outside of is not drawn, nor what is beyond that wall, nor a roof it is above. A wall
 * goes or comes as the camera passes through it, seen along itself: there is nothing to see of that.
 * Everything is in the building's own axes.
 */
export class Sight {
  private readonly plan: BuildingPlan;
  private readonly solids: readonly Solid[];
  private readonly boxes: readonly Extent[];
  private readonly away: boolean[];
  private readonly hull: { x: number; z: number };
  constructor(plan: BuildingPlan, solids: readonly Solid[]) {
    this.plan = plan;
    this.solids = solids;
    this.boxes = solids.map(extent);
    this.away = solids.map(() => false);
    const ends = plan.walls.flatMap((w) => [w.from, w.to]);
    this.hull = {
      x: Math.max(...ends.map((e) => Math.abs(e[0]))),
      z: Math.max(...ends.map((e) => Math.abs(e[1]))),
    };
  }

  roomAt(p: { x: number; z: number }): number {
    return this.plan.rooms.findIndex(
      (r) => Math.abs(p.x - r.x) <= r.hx && Math.abs(p.z - r.z) <= r.hz,
    );
  }

  /** `chest`: the middle of the player; `eye`: the camera. */
  view(chest: Spot, eye: Spot): View {
    const room = this.plan.rooms[this.roomAt(chest)];
    if (!room) return this.outside(chest, eye);
    const { x, z } = this.hull;
    const sides = [
      [1, 0, room.x + room.hx, 'x+'],
      [-1, 0, room.hx - room.x, 'x-'],
      [0, 1, room.z + room.hz, 'z+'],
      [0, -1, room.hz - room.z, 'z-'],
    ] as const;
    const past = sides.filter(([a, b, k]) => a * eye.x + b * eye.z > k - LENS);
    // The ones with the wood behind them, and how far out of each the camera is.
    const open = past.filter(([a, b, k]) => k > Math.abs(a) * x + Math.abs(b) * z - 1e-6);
    const top = underRoof(this.plan, 0);
    const slope = top - underRoof(this.plan, 1);
    /** Whether the camera is at the roof's half over there, or above it. */
    const above = (half: number) => eye.y > top - slope * half * eye.z - ROOF;
    const drawn = this.solids.map(({ kind, id }, i) => {
      const box = this.boxes[i]!;
      // The next room's floor stays, a step outside an open wall does not.
      if (kind === 'floor') return !open.some(([a, b, k]) => nearest(box, a, b) > k - WALL);
      if (kind === 'roof') return !above(box[2]![1] > 0.5 ? 1 : -1);
      if (kind === 'dark') {
        const [side, corner] = id!.split(' ');
        // Without half of the roof one looks out over its ridge and its gables.
        if (corner === 'over') return above(1) || above(-1) || open.some((o) => o[3] === side);
        if (corner === 'ridge') return above(1) || above(-1);
        // Not before the other open side, where there are two.
        return open.some((o) => o[3] === side) && !open.some((o) => o[3] === corner);
      }
      // Wholly on the camera's side of a wall that is not there.
      if (past.some(([a, b, k]) => nearest(box, a, b) > k - WALL)) return false;
      return kind === 'furniture' || kind === 'curtain' ? this.clear(i, chest, eye) : true;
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
    if (long < 1e-6) return { drawn, from: null };
    [nx, nz] = [nx / long, nz / long];
    const d = -Math.abs(nx) * (x + EDGE) - Math.abs(nz) * (z + EDGE);
    return { drawn, from: nx * eye.x + nz * eye.z < d ? { nx, nz, d } : null };
  }

  private clear(i: number, chest: Spot, eye: Spot): boolean {
    const box = this.boxes[i]!;
    if (box[1]![1] < TALL) return true;
    this.away[i] = crosses(box, chest, eye, HIDES + (this.away[i] ? SLACK : 0));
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
    const clear = !crosses(whole, chest, eye, 0);
    return {
      drawn: this.solids.map(({ kind }) => kind !== 'dark' && (clear || kind === 'floor')),
      from: null,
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

/** A building as drawn: one mesh, its solids in turn, from which the ones in the way are left out. */
export class Cutaway {
  readonly sight: Sight;
  private readonly mesh: InstancedMesh;
  private readonly ends: readonly number[];
  private readonly at: { x: number; y: number; z: number; c: number; s: number };
  private was = '';
  private shown = 0;
  /** Where what throws its shadow starts, and how much that is. */
  private casts = 0;
  private whole = 0;
  private readonly dark: readonly boolean[];
  private bent = false;

  /** `parts`: each solid's own shape, merged into `mesh` in the same order and indexed. */
  constructor(
    plan: BuildingPlan,
    solids: readonly Solid[],
    parts: readonly BufferGeometry[],
    mesh: InstancedMesh,
    at: { x: number; y: number; z: number; yaw: number },
  ) {
    this.sight = new Sight(plan, solids);
    this.mesh = mesh;
    this.dark = solids.map((o) => o.kind === 'dark');
    let end = 0;
    this.ends = parts.map((g) => (end += g.getAttribute('position').count));
    this.at = { ...at, c: Math.cos(at.yaw), s: Math.sin(at.yaw) };
    // Its shadow stays whole: the wall is still there.
    mesh.onBeforeShadow = () => mesh.geometry.setDrawRange(this.casts, this.whole);
    mesh.onBeforeRender = () => mesh.geometry.setDrawRange(0, this.shown);
  }

  /** Whether a spot is in one of its rooms. */
  holds(x: number, z: number): boolean {
    return this.sight.roomAt(this.own({ x, y: 0, z })) >= 0;
  }

  private own(p: Spot): Spot {
    const { x, y, z, c, s } = this.at;
    const [dx, dz] = [p.x - x, p.z - z];
    return { x: dx * c - dz * s, y: p.y - y, z: dx * s + dz * c };
  }

  /** Once the camera stands where it will. `chest`: whom it follows, or nobody. */
  update(camera: Camera, chest: Spot | null): void {
    const lens = camera as PerspectiveCamera;
    if (this.bent) lens.updateProjectionMatrix();
    this.bent = false;
    const view = chest && this.sight.view(this.own(chest), this.own(camera.position));
    this.draw(view ? view.drawn : this.dark.map((d) => !d));
    if (!view?.from) return;
    const { nx, nz, d } = view.from;
    const { x, z, c, s } = this.at;
    // Back to the world, and from there to what the camera sees.
    const [wx, wz] = [nx * c + nz * s, nz * c - nx * s];
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    const off = wx * (camera.position.x - x) + wz * (camera.position.z - z) - d;
    // It has to be before the lens by more than what is never drawn there anyway.
    if (-off < lens.near * 2) return;
    plane.set(wx * e[0]! + wz * e[2]!, wx * e[4]! + wz * e[6]!, wx * e[8]! + wz * e[10]!, off);
    startAt(lens, plane);
    this.bent = true;
  }

  private draw(drawn: readonly boolean[]): void {
    const key = drawn.map(Number).join('');
    if (key === this.was) return;
    this.was = key;
    const index = this.mesh.geometry.getIndex()!;
    const { dark } = this;
    let n = 0;
    const put = (want: (i: number) => boolean) => {
      this.ends.forEach((end, i) => {
        if (want(i)) for (let v = this.ends[i - 1] ?? 0; v < end; v++) index.setX(n++, v);
      });
      return n;
    };
    // What is drawn lies together, and so does all that throws a shadow, which the dark does not.
    this.casts = put((i) => dark[i]! && drawn[i]!);
    this.shown = put((i) => !dark[i] && drawn[i]!);
    this.whole = put((i) => !dark[i] && !drawn[i]) - this.casts;
    put((i) => dark[i]! && !drawn[i]);
    index.needsUpdate = true;
  }
}
