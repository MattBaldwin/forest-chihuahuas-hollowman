import { type BuildingPlan, solids, underRoof } from './building';

/** A camera this near a wall sees its own lens in it (m). */
const LENS = 0.25;
/** Nearer than this its lens would be in the wall (m). */
const TOUCH = 0.12;
/** Beside a wall the way back along it is short or long by a hair's breadth: this far off, not. */
const GRAZES = 0.3;
/** How far ahead of a turn it looks (s), in so many parts. */
const FORESEES = 0.35;
const LOOKS = 4;
/** Further off than this there is nothing to ask (m). */
const FAR = 20;
/** This near its place in the room it is there (m). */
const NEARLY = 0.1;
/** A half space: inside is where a·x + b·y + c·z <= d. */
type Plane = readonly [number, number, number, number];

/** How far along a ray it stays inside all of the planes, each `wider` out (m). */
function within(planes: readonly Plane[], o: Ray, d: Ray, wider = 0): number {
  let far = Infinity;
  for (const [a, b, c, k] of planes) {
    const toward = a * d[0] + b * d[1] + c * d[2];
    if (toward > 1e-9) far = Math.min(far, (k + wider - a * o[0] - b * o[1] - c * o[2]) / toward);
  }
  return Math.max(0, far);
}
type Ray = readonly [number, number, number];

/** How far along a ray it first comes within `off` of a box, or Infinity: 0 if it starts there. */
function into(box: readonly (readonly [number, number])[], o: Ray, d: Ray, off: number): number {
  let [first, last] = [0, Infinity];
  for (let i = 0; i < 3; i++) {
    const [lo, hi] = [box[i]![0] - off, box[i]![1] + off];
    if (Math.abs(d[i]!) < 1e-9) {
      if (o[i]! < lo || o[i]! > hi) return Infinity;
      continue;
    }
    const [a, b] = [(lo - o[i]!) / d[i]!, (hi - o[i]!) / d[i]!];
    first = Math.max(first, Math.min(a, b));
    last = Math.min(last, Math.max(a, b));
  }
  return first < last ? first : Infinity;
}
/** The same for the lens; who stands close to a wall already has it only not go in. */
const upTo = (box: readonly (readonly [number, number])[], o: Ray, d: Ray): number =>
  into(box, o, d, LENS) || into(box, o, d, TOUCH) || Infinity;

/**
 * How far behind the player the camera may be in and round a building (#485). In a room it stays in
 * that room: a room has no corner that sticks into it, so it never jumps, however they turn. While
 * it is still outside, behind someone going in at a door, it comes along once the wall is between.
 */
export class Indoors {
  private readonly rooms: { x: number; z: number; hx: number; hz: number; planes: Plane[] }[];
  private readonly boxes: (readonly [number, number])[][];
  private readonly at: { x: number; y: number; z: number; yaw: number };
  private room = -1;
  /** Whether the camera is in the player's room by now. */
  private along = false;
  private heading = 0;

  constructor(plan: BuildingPlan, at: { x: number; y: number; z: number; yaw: number }) {
    this.at = at;
    const thick = Math.max(...plan.walls.map((w) => w.t)) / 2 + LENS;
    const end = Math.max(...plan.walls.flatMap((w) => [w.from[1], w.to[1]]));
    const up = (underRoof(plan, 0) - underRoof(plan, end)) / end;
    const long = Math.hypot(1, up);
    this.rooms = plan.rooms.map(({ x, z, hx, hz }) => ({
      x,
      z,
      hx,
      hz,
      planes: [
        [1, 0, 0, x + hx - thick],
        [-1, 0, 0, hx - x - thick],
        [0, 0, 1, z + hz - thick],
        [0, 0, -1, hz - z - thick],
        ...[1, -1].map((s): Plane => [
          0,
          1 / long,
          (s * up) / long,
          underRoof(plan, 0) / long - LENS,
        ]),
      ],
    }));
    // Nobody comes in by a window, and nor does it.
    const walls = plan.walls.map((w) => ({ ...w, openings: w.openings?.filter((o) => !o.sill) }));
    this.boxes = solids({ ...plan, walls })
      .filter((s) => s.kind === 'wall' || s.kind === 'inner')
      .map(({ points }) =>
        [0, 1, 2].map((k) => {
          const along = points.filter((_, i) => i % 3 === k);
          return [Math.min(...along), Math.max(...along)] as const;
        }),
      );
  }

  /**
   * The distance to go for, and the one never to be passed, along a ray from the player; `now` is
   * how far out the camera is, `passed` the time since it was last asked (s).
   */
  limit(from: Ray, dir: Ray, now: number, passed: number): readonly [goal: number, most: number] {
    const { o, d, room } = this.turned(from, dir);
    if (Math.hypot(o[0], o[2]) > FAR) return [Infinity, Infinity];
    const wall = this.boxes.reduce((least, b) => Math.min(least, upTo(b, o, d)), Infinity);
    if (room !== this.room) this.along = false;
    this.room = room;
    if (room < 0) return [wall, Infinity];
    const { planes } = this.rooms[room]!;
    const space = within(planes, o, d);
    // Turning, it comes in for the wall that is about to be behind them, not once it is.
    const heading = Math.atan2(d[0], d[2]);
    const off = heading - this.heading;
    const turning =
      passed > 0 && passed < 0.5 ? Math.atan2(Math.sin(off), Math.cos(off)) / passed : 0;
    this.heading = heading;
    let goal = space;
    for (let i = 1; i <= LOOKS && Math.abs(turning) > 0.05; i++) {
      const a = (turning * FORESEES * i) / LOOKS;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      goal = Math.min(goal, within(planes, o, [d[0] * c + d[2] * s, d[1], d[2] * c - d[0] * s]));
    }
    if (now <= within(planes, o, d, NEARLY) + 0.01) this.along = true;
    // The roof has no way in.
    const roof = within(this.rooms[room]!.planes.slice(4), o, d);
    return this.along ? [goal, space + LENS - TOUCH] : [Math.min(wall, roof), Infinity];
  }

  /** How far the camera may step out to the shoulder: never so that it grazes along a wall. */
  aside(from: Ray, dir: Ray): number {
    const { o, d, room } = this.turned(from, dir);
    return room < 0 ? Infinity : Math.max(0, within(this.rooms[room]!.planes, o, d) - GRAZES);
  }

  /** A ray in the building's own axes, and the room it starts in, or -1. */
  private turned(from: Ray, dir: Ray): { o: Ray; d: Ray; room: number } {
    const { x, y, z, yaw } = this.at;
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const turn = ([a, h, b]: Ray): Ray => [a * c - b * s, h, a * s + b * c];
    const o = turn([from[0] - x, from[1] - y, from[2] - z]);
    const room = this.rooms.findIndex(
      (r) => Math.abs(o[0] - r.x) <= r.hx && Math.abs(o[2] - r.z) <= r.hz,
    );
    return { o, d: turn(dir), room };
  }
}
