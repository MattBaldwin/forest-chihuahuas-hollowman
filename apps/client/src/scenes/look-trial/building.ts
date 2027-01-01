import { BufferAttribute, type BufferGeometry, Color, Vector3 } from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';

/**
 * A building to walk into (#485), as data: rooms, walls with their openings, and where its things
 * stand. Metres, its own axes: x to the right and z towards whoever looks at its front; y is up
 * from its floor. Nothing here knows which building it is.
 */
export interface Box {
  x: number;
  z: number;
  /** Half its size either way. */
  hx: number;
  hz: number;
}
export interface Room extends Box {
  id: string;
}
/** A gap in a wall: `at` metres along it from its start, `w` wide, from `sill` up to `top`. */
export interface Opening {
  at: number;
  w: number;
  sill: number;
  top: number;
}
/** From one point to another along x or z, in order of x or z. */
export interface Wall {
  from: readonly [number, number];
  to: readonly [number, number];
  /** How thick. */
  t: number;
  openings?: readonly Opening[];
}
export interface Spot {
  x: number;
  z: number;
  yaw: number;
}
export interface BuildingPlan {
  rooms: readonly Room[];
  walls: readonly Wall[];
  /** Where a doorway's middle is, and the rooms it joins; `null` is outside. */
  doorways: readonly {
    id: string;
    rooms: readonly [string, string | null];
    x: number;
    z: number;
  }[];
  /** Who hides is at x, z and looks out along `yaw`; `stand` is where they get in and out. */
  hides: readonly (Spot & {
    room: string;
    form: 'WARDROBE' | 'UNDER_BED' | 'CURTAIN';
    stand: readonly [number, number];
  })[];
  /** Solid furniture: its box and how high it stands. */
  furniture: readonly (Box & { id: string; h: number; from?: number })[];
  /** What hangs there and lets everyone through. */
  curtains: readonly (Box & { id: string; h: number; from: number })[];
  /** Where to stand to do the task, and where what it needs may lie, `y` above the floor. */
  socket: Spot & { room: string };
  pieces: readonly (Spot & { room: string; y: number })[];
  chest: Spot & { room: string };
  /** The roof: its ridge runs along x above z = 0. */
  roof: { eaves: number; ridge: number; over: number; t: number };
  /** The floor's height above the ground around it. */
  floor: number;
}

/** A door, a window: the same everywhere in a house. */
const DOOR = { w: 1.2, sill: 0, top: 2.15 };
const WINDOW = { w: 1.1, sill: 1, top: 1.95 };
const OUT = 0.24;
const IN = 0.14;

/**
 * Three rooms round one loop: from each there are two ways on, or one and a place to hide. The
 * task is the furthest from the door.
 */
export const CABIN: BuildingPlan = {
  rooms: [
    { id: 'front', x: -2.1, z: 0, hx: 2.9, hz: 4.25 },
    { id: 'bedroom', x: 2.9, z: 2.125, hx: 2.1, hz: 2.125 },
    { id: 'store', x: 2.9, z: -2.125, hx: 2.1, hz: 2.125 },
  ],
  walls: [
    {
      from: [-5, 4.25],
      to: [5, 4.25],
      t: OUT,
      openings: [
        { at: 1.1, ...WINDOW },
        { at: 3.6, ...DOOR },
        { at: 8, ...WINDOW },
      ],
    },
    { from: [-5, -4.25], to: [5, -4.25], t: OUT, openings: [{ at: 2.6, ...WINDOW }] },
    { from: [-5, -4.25], to: [-5, 4.25], t: OUT, openings: [{ at: 5.35, ...WINDOW }] },
    { from: [5, -4.25], to: [5, 4.25], t: OUT, openings: [{ at: 2.35, ...WINDOW }] },
    {
      from: [0.8, -4.25],
      to: [0.8, 4.25],
      t: IN,
      openings: [
        { at: 1.1, ...DOOR },
        { at: 6.25, ...DOOR },
      ],
    },
    { from: [0.8, 0], to: [5, 0], t: IN, openings: [{ at: 3.3, ...DOOR }] },
  ],
  doorways: [
    { id: 'door', rooms: ['front', null], x: -1.4, z: 4.25 },
    { id: 'front-store', rooms: ['front', 'store'], x: 0.8, z: -3.15 },
    { id: 'front-bedroom', rooms: ['front', 'bedroom'], x: 0.8, z: 2 },
    { id: 'bedroom-store', rooms: ['bedroom', 'store'], x: 4.1, z: 0 },
  ],
  hides: [
    { room: 'front', form: 'CURTAIN', x: -2.4, z: -3.85, yaw: 0, stand: [-2.4, -3.05] },
    { room: 'bedroom', form: 'UNDER_BED', x: 2.1, z: 3.5, yaw: Math.PI, stand: [2.1, 2.5] },
    { room: 'store', form: 'WARDROBE', x: 1.9, z: -0.4, yaw: Math.PI, stand: [1.9, -1.2] },
  ],
  furniture: [
    { id: 'table', x: -3.2, z: 0.3, hx: 0.8, hz: 0.45, h: 0.76 },
    { id: 'stove', x: -4.4, z: -3.55, hx: 0.4, hz: 0.4, h: 0.95 },
    { id: 'shelf', x: 0.5, z: 0.1, hx: 0.18, hz: 0.6, h: 1.7 },
    { id: 'bed', x: 2.1, z: 3.5, hx: 1.05, hz: 0.5, h: 0.62, from: 0.38 },
    { id: 'wardrobe', x: 1.9, z: -0.4, hx: 0.55, hz: 0.32, h: 2 },
    { id: 'generator', x: 3.3, z: -3.75, hx: 0.55, hz: 0.36, h: 0.9 },
    { id: 'chest', x: -4.5, z: 3.65, hx: 0.3, hz: 0.45, h: 0.5 },
  ],
  curtains: [{ id: 'curtain', x: -2.4, z: -3.5, hx: 0.75, hz: 0.04, h: 2.1, from: 0.05 }],
  socket: { room: 'store', x: 3.3, z: -3, yaw: 0 },
  pieces: [
    { room: 'front', x: -2.9, z: 0.3, y: 0.76, yaw: 0 },
    { room: 'front', x: 0.5, z: 0.1, y: 1.1, yaw: 0 },
    { room: 'bedroom', x: 4.6, z: 3.85, y: 0, yaw: 0 },
    { room: 'store', x: 4.6, z: -3.85, y: 0, yaw: 0 },
  ],
  chest: { room: 'front', x: -3.8, z: 3.65, yaw: -Math.PI / 2 },
  roof: { eaves: 2.6, ridge: 4.5, over: 0.5, t: 0.14 },
  floor: 0.16,
};

/** A convex solid: its corners, x, y and z in turn. What it is, for its colour. */
export interface Solid {
  kind: 'floor' | 'wall' | 'inner' | 'roof' | 'furniture' | 'curtain' | 'dark';
  id?: string;
  points: number[];
}

/** How deep walls go into the ground (m): on a slope nothing opens under them. */
const DEEP = 0.5;
/** And how deep its floor, whose edge shows where a wall is not drawn (`Cutaway`) (m). */
const CUT = 2.5;

/** How high the roof's underside is above the ground around, `z` metres from under its ridge. */
export function underRoof({ roof, walls, floor }: BuildingPlan, z: number): number {
  const end = Math.max(...walls.flatMap((w) => [w.from[1], w.to[1]]));
  return floor + roof.ridge - ((roof.ridge - roof.eaves) * Math.abs(z)) / end;
}

/** All shapes of a building, `y` from the ground: to draw grey and, but for curtains, to bump into. */
export function solids(plan: BuildingPlan): Solid[] {
  const out: Solid[] = [];
  const { roof, floor } = plan;
  const z1 = Math.max(...plan.walls.flatMap((w) => [w.from[1], w.to[1]]));
  const x1 = Math.max(...plan.walls.flatMap((w) => [w.from[0], w.to[0]]));
  const under = (z: number) => underRoof(plan, z);
  const box = (x0: number, x2: number, z0: number, z2: number, y0: number, y2?: number) => {
    const points: number[] = [];
    const zs = y2 === undefined && z0 < 0 && z2 > 0 ? [z0, 0, z2] : [z0, z2];
    for (const x of [x0, x2]) for (const z of zs) points.push(x, y0, z, x, y2 ?? under(z), z);
    return points;
  };
  // A floor to each room: with one of them out of the picture the next still has its own edge.
  for (const r of plan.rooms) {
    const [x0, x2, z0, z2] = [r.x - r.hx, r.x + r.hx, r.z - r.hz, r.z + r.hz];
    const out1 = (v: number, end: number) => (Math.abs(Math.abs(v) - end) < 1e-6 ? 0.1 : 0);
    out.push({
      kind: 'floor',
      points: box(
        ...([x0 - out1(x0, x1), x2 + out1(x2, x1), z0 - out1(z0, z1), z2 + out1(z2, z1)] as const),
        -CUT,
        floor,
      ),
    });
  }
  for (const { from, to, t, openings = [] } of plan.walls) {
    const alongX = from[1] === to[1];
    const kind = t === IN ? 'inner' : 'wall';
    const start = alongX ? from[0] : from[1];
    const end = (alongX ? to[0] : to[1]) - start;
    // In two where another wall meets it: each part belongs to one room.
    const meets = plan.walls
      .filter((w) => (w.from[1] === w.to[1]) !== alongX)
      .map((w) => (alongX ? w.from[0] : w.from[1]) - start);
    const piece = (a: number, b: number, y0: number, y2?: number) => {
      const ends = [a, ...meets.filter((m) => m > a + 0.2 && m < b - 0.2), b];
      for (let i = 1; i < ends.length; i++) {
        const [u, v] = [start + ends[i - 1]!, start + ends[i]!];
        out.push({
          kind,
          points: alongX
            ? box(u, v, from[1] - t / 2, from[1] + t / 2, y0, y2)
            : box(from[0] - t / 2, from[0] + t / 2, u, v, y0, y2),
        });
      }
    };
    let done = kind === 'wall' ? -OUT / 2 : 0;
    const last = kind === 'wall' ? end + OUT / 2 : end;
    for (const o of openings) {
      const [a, b] = [o.at - o.w / 2, o.at + o.w / 2];
      piece(done, a, -DEEP);
      if (o.sill > 0) piece(a, b, -DEEP, floor + o.sill);
      piece(a, b, floor + o.top);
      done = b;
    }
    piece(done, last, -DEEP);
  }
  for (const s of [-1, 1]) {
    const edge = s * (z1 + roof.over);
    const points: number[] = [];
    for (const x of [-x1 - roof.over, x1 + roof.over])
      for (const z of [0, edge]) points.push(x, under(z), z, x, under(z) + roof.t, z);
    out.push({ kind: 'roof', points });
  }
  const stands = (
    kind: Solid['kind'],
    { id, x, z, hx, hz, h, from = 0 }: BuildingPlan['furniture'][number],
  ) => out.push({ kind, id, points: box(x - hx, x + hx, z - hz, z + hz, floor + from, floor + h) });
  for (const f of plan.furniture) stands('furniture', f);
  for (const f of plan.curtains) stands('curtain', f);
  // A step before the door.
  const door = plan.doorways.find((d) => d.rooms[1] === null)!;
  out.push({
    kind: 'floor',
    points: box(door.x - 0.8, door.x + 0.8, door.z, door.z + 0.9, -DEEP, floor / 2),
  });
  return out;
}

/** How far outside the middle of its walls the dark round a cut building lies (m). */
export const ROUND = 0.13;
const WIDE = 40;
/**
 * What is round a building where a whole side of it is left out of the picture (`Cutaway`): dark, or
 * one would look past the open room at the wood. Four to each side: below it, above, and to either
 * side; `id` is that side, and for the last two which corner they are at, or `over` a gable.
 */
export function surround(plan: BuildingPlan): Solid[] {
  const x1 = Math.max(...plan.walls.flatMap((w) => [w.from[0], w.to[0]]));
  const z1 = Math.max(...plan.walls.flatMap((w) => [w.from[1], w.to[1]]));
  const { floor, roof } = plan;
  const ridge = floor + roof.ridge;
  const out: Solid[] = [];
  const slab = (
    id: string,
    level: readonly (readonly [number, number])[],
    turn: boolean,
    at: number,
  ) => {
    const points: number[] = [];
    // A centimetre thick, outwards.
    for (const off of [at, at + Math.sign(at) * 0.01])
      for (const [u, y] of level) points.push(turn ? off : u, y, turn ? u : off);
    out.push({ kind: 'dark', id, points });
  };
  for (const turn of [true, false])
    for (const s of [1, -1]) {
      const id = `${turn ? 'x' : 'z'}${s > 0 ? '+' : '-'}`;
      const [half, at] = [(turn ? z1 : x1) + ROUND, s * ((turn ? x1 : z1) + ROUND)];
      const square = (a: number, b: number, lo: number, hi: number) =>
        [
          [a, lo],
          [b, lo],
          [b, hi],
          [a, hi],
        ] as const;
      slab(id, square(-half, half, -WIDE, floor), turn, at);
      // Above the roof: over its ends along its slopes, and over its ridge.
      if (turn) {
        const low = underRoof(plan, half);
        for (const e of [-1, 1])
          slab(
            `${id} over`,
            [
              [0, ridge],
              [e * half, low],
              [e * half, WIDE],
              [0, WIDE],
            ],
            turn,
            at,
          );
      } else if (s > 0) slab('z ridge', square(-half, half, ridge, WIDE), turn, 1e-3);
      for (const e of [1, -1])
        slab(
          `${id} ${turn ? 'z' : 'x'}${e > 0 ? '+' : '-'}`,
          square(e * half, e * WIDE, -WIDE, WIDE),
          turn,
          at,
        );
    }
  return out;
}

const GREY = {
  floor: '#6f6a62',
  wall: '#8d877c',
  inner: '#a39c8f',
  roof: '#5c5a57',
  furniture: '#b08a5a',
  curtain: '#7d6a78',
  dark: '#050607',
} as const;
/** The building as plain grey shapes, for walking through before anything of it is made. */
export function greyBuilding(all: readonly Solid[]): BufferGeometry[] {
  return all.map(({ kind, points }) => {
    const at: Vector3[] = [];
    for (let i = 0; i < points.length; i += 3)
      at.push(new Vector3(points[i], points[i + 1], points[i + 2]));
    const g = new ConvexGeometry(at);
    const n = g.getAttribute('position').count;
    const c = new Color(GREY[kind]);
    g.setAttribute(
      'color',
      new BufferAttribute(
        new Float32Array(n * 3).map((_, i) => c.toArray()[i % 3]!),
        3,
      ),
    );
    g.setAttribute('uv', new BufferAttribute(new Float32Array(n * 2).fill(0.5), 2));
    g.setAttribute('aWind', new BufferAttribute(new Float32Array(n), 1));
    // Whole, however near the lens: one is in it (`HOLD`).
    g.setAttribute('aHold', new BufferAttribute(new Float32Array(n).fill(1), 1));
    g.setAttribute('aCard', new BufferAttribute(new Float32Array(n * 2), 2));
    return g;
  });
}
