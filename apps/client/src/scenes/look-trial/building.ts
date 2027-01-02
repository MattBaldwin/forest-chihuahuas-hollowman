import { BufferAttribute, type BufferGeometry, Color, Vector3 } from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { HOUSE_UV } from './material';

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
  /** Boards are nailed across it. */
  shut?: boolean;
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
  /** What belongs to some of that and stands beside it: drawn with it, but with a body of its own. */
  loose?: readonly (Box & { id: string; h: number })[];
  /** What stands against it outside, on the ground. */
  yard?: readonly (Box & { id: string; h: number })[];
  /** What hangs there and lets everyone through. */
  curtains: readonly (Box & { id: string; h: number; from: number })[];
  /** Where to stand to do the task, and where what it needs may lie, `y` above the floor. */
  socket: Spot & { room: string };
  /** Before what hangs on a wall for the look of it, facing that wall. */
  fuses: Spot & { room: string };
  pieces: readonly (Spot & { room: string; y: number })[];
  chest: Spot & { room: string };
  /** The roof: its ridge runs along x above z = 0. */
  roof: {
    eaves: number;
    ridge: number;
    over: number;
    t: number;
    /** Where it has fallen in: each on one side of the ridge. */
    holes?: readonly Box[];
  };
  /** The floor's height above the ground around it. */
  floor: number;
}

/** A door, a window: the same everywhere in a house. */
export const DOOR = { w: 1.2, sill: 0, top: 2.15 };
const WINDOW = { w: 1.1, sill: 1, top: 1.95 };
const OUT = 0.24;
const IN = 0.14;

/**
 * Three rooms round one loop, and a way out at the back for who has something coming in at the
 * front. The task is the furthest from the front door.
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
    { from: [-5, -4.25], to: [-5, 4.25], t: OUT, openings: [{ at: 5.35, ...WINDOW, shut: true }] },
    { from: [5, -4.25], to: [5, 4.25], t: OUT, openings: [{ at: 2.35, ...DOOR }] },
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
    { id: 'back-door', rooms: ['store', null], x: 5, z: -1.9 },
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
    { id: 'generator', x: 3, z: -3.75, hx: 0.55, hz: 0.36, h: 0.9 },
    { id: 'chest', x: -4.5, z: 3.65, hx: 0.3, hz: 0.45, h: 0.5 },
  ],
  loose: [
    { id: 'stool', x: -2.95, z: 0.87, hx: 0.17, hz: 0.17, h: 0.46 },
    { id: 'fallen-stool', x: -3.96, z: -0.84, hx: 0.25, hz: 0.28, h: 0.36 },
    { id: 'firewood', x: -3.64, z: -3.7, hx: 0.19, hz: 0.22, h: 0.3 },
    { id: 'can', x: 3.84, z: -3.85, hx: 0.17, hz: 0.09, h: 0.48 },
  ],
  yard: [
    { id: 'barrel', x: 2.15, z: 4.75, hx: 0.3, hz: 0.3, h: 0.88 },
    { id: 'logs', x: 4.05, z: 4.62, hx: 0.55, hz: 0.24, h: 0.6 },
  ],
  curtains: [{ id: 'curtain', x: -2.4, z: -3.5, hx: 0.75, hz: 0.04, h: 2.1, from: 0.05 }],
  // At the crank, on the end of it that one sees from the doorway.
  socket: { room: 'store', x: 2, z: -3.5, yaw: -Math.PI / 2 },
  fuses: { room: 'store', x: 3, z: -3, yaw: 0 },
  pieces: [
    { room: 'front', x: -2.9, z: 0.3, y: 0.76, yaw: 0 },
    { room: 'front', x: 0.5, z: 0.1, y: 1.1, yaw: 0 },
    { room: 'bedroom', x: 4.6, z: 3.85, y: 0, yaw: 0 },
    { room: 'store', x: 4.6, z: -3.85, y: 0, yaw: 0 },
  ],
  chest: { room: 'front', x: -3.8, z: 3.65, yaw: -Math.PI / 2 },
  roof: {
    eaves: 2.6,
    ridge: 4.5,
    over: 0.5,
    t: 0.14,
    // The first is the middle of it; the others lie against it, each a board or two wide.
    holes: [
      { x: -1.15, z: -1.64, hx: 0.5, hz: 0.6 },
      { x: -0.52, z: -1.76, hx: 0.13, hz: 0.24 },
      { x: -1.77, z: -2.12, hx: 0.12, hz: 0.12 },
    ],
  },
  floor: 0.16,
};

/** A convex solid: its corners, x, y and z in turn. What it is, for its colour. */
export interface Solid {
  kind: 'floor' | 'wall' | 'inner' | 'roof' | 'furniture' | 'curtain' | 'trim';
  id?: string;
  /** Which half of the roof it belongs to, and goes with. */
  half?: 1 | -1;
  /** A rafter: where along the ridge it is (m). */
  rafter?: number;
  /** Something on a rope from the ridge: where (m). */
  hangs?: readonly [x: number, z: number];
  /** Which wall it is fixed to, and goes with: along x or z, and where that wall stands. */
  wall?: readonly ['x' | 'z', number];
  /** On the outside of that wall, where nobody in the house sees it. */
  out?: true;
  /** What of it stops a body, if it is more than a trim: corners, as in `points`. */
  body?: number[];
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

/** A rafter: how wide and how high (m). */
export const RAFTER = { w: 0.1, h: 0.15 };
/** Nearer under the boards than this the lens is among the rafters, and all the more so by there (m), */
const AMONG = [0.8, 0.35] as const;
/** as far along the ridge as from this one on, and wholly from that (m). */
const ASIDE = [1.6, 0.45] as const;
const eased = ([from, to]: readonly [number, number], v: number) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
/**
 * How far a rafter at `x` is drawn up into the boards (0 to 1), for an eye there: held upright the
 * camera stands right under the roof, and one that hung where it is would pass before the lens and
 * cover all.
 */
export function drawnUp(
  plan: BuildingPlan,
  x: number,
  eye: { x: number; y: number; z: number },
): number {
  return eased(AMONG, underRoof(plan, eye.z) - eye.y) * eased(ASIDE, Math.abs(eye.x - x));
}
/** So near a thing on a rope the lens makes room for it, and from there it is wholly up (m), */
const ROPE = [1.9, 0.75] as const;
/** for an eye no further than this under its end (m). */
const UNDER = [0.9, 0.3] as const;
/** How far something that hangs from the ridge down to `end` is drawn up, for an eye there. */
export function reeledIn(
  [x, z]: readonly [number, number],
  end: number,
  eye: { x: number; y: number; z: number },
): number {
  return eased(ROPE, Math.hypot(eye.x - x, eye.z - z)) * eased(UNDER, end - eye.y);
}
/** A little before it is wholly up it is gone, or a line would stay on the boards. */
const GONE = 1.05;
/** What is left then of how far it hangs, and at the end it is in the boards (below 0), */
export const hung = (up: number): number => 1 - GONE * up;
/** and of its width: it narrows last. */
export const narrowed = (up: number): number => Math.max(0, 1 - (GONE * up) ** 4);
/** The beam they meet at, just under the roof. */
export const RIDGE = { w: 0.18, h: 0.24 };
/** How far apart the rafters over a room are, and where its first is (m). */
export function spaced(room: Box): [step: number, first: number] {
  const [a, b] = [room.x - room.hx, room.x + room.hx];
  const step = (b - a) / Math.round((b - a) / 0.95);
  return [step, a + step / 2];
}

/** All shapes of a building, `y` from the ground: to draw grey and, but for curtains, to bump into. */
export function solids(plan: BuildingPlan): Solid[] {
  const out: Solid[] = [];
  const { roof, floor } = plan;
  const z1 = Math.max(...plan.walls.flatMap((w) => [w.from[1], w.to[1]]));
  const x1 = Math.max(...plan.walls.flatMap((w) => [w.from[0], w.to[0]]));
  const under = (z: number) => underRoof(plan, z);
  // Walls go a little into the roof.
  const into = roof.t / 3;
  const box = (x0: number, x2: number, z0: number, z2: number, y0: number, y2?: number) => {
    const points: number[] = [];
    const zs = y2 === undefined && z0 < 0 && z2 > 0 ? [z0, 0, z2] : [z0, z2];
    for (const x of [x0, x2])
      for (const z of zs) points.push(x, y0, z, x, y2 ?? under(z) + into, z);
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
      .filter((w) =>
        [w.from, w.to].some((p) => Math.abs(alongX ? p[1] - from[1] : p[0] - from[0]) < 1e-6),
      )
      .map((w) => (alongX ? w.from[0] : w.from[1]) - start);
    const piece = (a: number, b: number, y0: number, y2?: number, t2 = t) => {
      const ends = [a, ...meets.filter((m) => m > a + 0.2 && m < b - 0.2), b];
      for (let i = 1; i < ends.length; i++) {
        const [u, v] = [start + ends[i - 1]!, start + ends[i]!];
        out.push({
          kind,
          points: alongX
            ? box(u, v, from[1] - t2 / 2, from[1] + t2 / 2, y0, y2)
            : box(from[0] - t2 / 2, from[0] + t2 / 2, u, v, y0, y2),
        });
      }
    };
    let done = kind === 'wall' ? -OUT / 2 : 0;
    const last = kind === 'wall' ? end + OUT / 2 : end;
    for (const o of openings) {
      const [a, b] = [o.at - o.w / 2, o.at + o.w / 2];
      piece(done, a, -DEEP);
      // Into the wall beside them and a hair in front of it: no light shows in the joint.
      const [c, d, t2] = [a - 0.06, b + 0.06, t + 0.006];
      if (o.sill > 0) piece(c, d, -DEEP, floor + o.sill, t2);
      piece(c, d, floor + o.top, undefined, t2);
      done = b;
    }
    piece(done, last, -DEEP);
  }
  for (const s of [-1, 1]) {
    const edge = s * (z1 + roof.over);
    const sheet = (a: number, b: number, c: number, d: number) => {
      const points: number[] = [];
      for (const x of [a, b])
        for (const z of [c, d]) points.push(x, under(z), z, x, under(z) + roof.t, z);
      out.push({ kind: 'roof', points, half: s as 1 | -1 });
    };
    // A piece to each room, and round a hole in four.
    const over = plan.rooms.filter((r) => r.z * s + r.hz > 1e-6);
    const ends = over
      .flatMap((r) => [r.x - r.hx, r.x + r.hx])
      .filter((x) => Math.abs(x) < x1 - 1e-6);
    const cuts = [...new Set(ends), x1 + roof.over].sort((a, b) => a - b);
    let from = -x1 - roof.over;
    for (const cut of cuts) {
      const holes = (roof.holes ?? []).filter((h) => h.z * s > 0 && h.x > from && h.x < cut);
      for (const h of holes.sort((a, b) => a.x - b.x)) {
        if (h.x - h.hx - from > 1e-6) sheet(from, h.x - h.hx, 0, edge);
        sheet(h.x - h.hx, h.x + h.hx, 0, h.z - s * h.hz);
        sheet(h.x - h.hx, h.x + h.hx, h.z + s * h.hz, edge);
        from = h.x + h.hx;
      }
      sheet(from, cut, 0, edge);
      from = cut;
    }
  }
  const stands = (
    kind: Solid['kind'],
    { id, x, z, hx, hz, h, from = 0 }: BuildingPlan['furniture'][number],
  ) => out.push({ kind, id, points: box(x - hx, x + hx, z - hz, z + hz, floor + from, floor + h) });
  for (const f of plan.furniture) stands('furniture', f);
  for (const f of plan.yard ?? []) stands('furniture', { ...f, from: -floor, h: f.h - floor });
  for (const f of plan.curtains) stands('curtain', f);
  // A step before each door.
  for (const { rooms, x, z } of plan.doorways) {
    if (rooms[1] !== null) continue;
    const beside = Math.abs(z) < z1 - 1e-6;
    const [a, b] = [x, z].map((v, k) =>
      (k === 0) === beside
        ? [Math.min(v, v + 0.9 * Math.sign(v)), Math.max(v, v + 0.9 * Math.sign(v))]
        : [v - 0.8, v + 0.8],
    ) as [[number, number], [number, number]];
    out.push({ kind: 'floor', points: box(...a, ...b, -DEEP, floor / 2) });
  }
  return out;
}

/** All there is to bump into, of what `furnish` draws: the solids, and what stands loose. */
export function bodiesOf(plan: BuildingPlan, drawn: readonly Solid[]): number[][] {
  const loose = (plan.loose ?? []).map(({ x, z, hx, hz, h }) =>
    [-hx, hx].flatMap((dx) =>
      [-hz, hz].flatMap((dz) => [0, h].flatMap((y) => [x + dx, plan.floor + y, z + dz])),
    ),
  );
  const own = drawn
    .filter((s) => s.kind !== 'curtain')
    .flatMap((s) => (s.kind === 'trim' ? (s.body ? [s.body] : []) : [s.points]));
  return [...own, ...loose];
}

export const GREY = {
  floor: '#6f6a62',
  wall: '#8d877c',
  inner: '#a39c8f',
  roof: '#5c5a57',
  furniture: '#b08a5a',
  curtain: '#7d6a78',
  trim: '#6b5138',
} as const;
/** Whether a face there looks into the rooms: on the inner side of the outer walls or
 * in an opening of theirs, under the roof. */
export function inRooms(plan: BuildingPlan): (x: number, y: number, z: number) => boolean {
  const ends = plan.walls.flatMap((w) => [w.from, w.to]);
  const [x1, z1] = [0, 1].map((k) => Math.max(...ends.map((e) => e[k]!))) as [number, number];
  return (x, y, z) =>
    Math.abs(x) < x1 + OUT / 3 &&
    Math.abs(z) < z1 + OUT / 3 &&
    y > plan.floor - 0.01 &&
    y < plan.floor + plan.roof.ridge + plan.roof.t / 2;
}
/** The building as plain grey shapes, for walking through before anything of it is made. */
export function greyBuilding(
  all: readonly Solid[],
  inside: (x: number, y: number, z: number) => boolean = () => false,
): BufferGeometry[] {
  return all.map(({ kind, points }) => {
    // Outer walls and the roof have a side to the wood; what is between them has not.
    const middle = [0, 2].map(
      (k) => (points.filter((_, i) => i % 3 === k).reduce((a, b) => a + b) * 3) / points.length,
    ) as [number, number];
    const top = Math.max(...points.filter((_, i) => i % 3 === 1));
    const within = kind !== 'wall' && kind !== 'roof' && inside(middle[0], top, middle[1]);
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
    const p = g.getAttribute('position');
    const uv = new Float32Array(n * 2).fill(0.5);
    for (let i = 0; i < n; i += 3) {
      const of = (k: number) => [0, 1, 2].map((v) => p.getComponent(i + v, k));
      const [x, z] = [0, 2].map((k) => of(k).reduce((a, b) => a + b) / 3) as [number, number];
      // Walls go down past the floor.
      const y = Math.max(...of(1));
      if (within || inside(x, y, z)) uv.fill(HOUSE_UV, i * 2, i * 2 + 6);
    }
    g.setAttribute('uv', new BufferAttribute(uv, 2));
    g.setAttribute('aWind', new BufferAttribute(new Float32Array(n), 1));
    // Whole, however near the lens: one is in it (`HOLD`).
    g.setAttribute('aHold', new BufferAttribute(new Float32Array(n).fill(1), 1));
    g.setAttribute('aCard', new BufferAttribute(new Float32Array(n * 2), 2));
    return g;
  });
}
