import {
  type BuildingPlan,
  drawnUp,
  hung,
  narrowed,
  RAFTER,
  RIDGE,
  type Room,
  type Solid,
  spaced,
  underRoof,
} from './building';

export type P3 = readonly [x: number, y: number, z: number];
/** A flat convex piece of a room's inside, and the way it faces. */
export interface Face {
  kind: Solid['kind'];
  n: P3;
  at: P3[];
  /** How far along `n` it lies: set back (`setBack`), it still shows what is there. */
  to?: number;
}
/** How far past the camera the room goes on (m). */
const PAST = 0.6;
/** This near a wall the lens would see into it: from there on it is not drawn (m), */
export const LENS = 0.3;
/** and what stands in for it moves off this much faster than the camera comes. */
const GIVES = 1.5;
/** Its openings slide shut while the camera comes this much nearer before that (m), */
const SHUTS = 0.5;
/** but not before someone in one of them, or this near it (m). */
const INTO = 0.5;
/** Just in front of the walls it goes on from: nothing flickers (m). */
const OFF = 0.004;
/** And so far over their edge, or a slit shows between them (m). */
const LAP = 0.03;

/**
 * A room that goes on to where the camera is (#485). On the sides in `past` its walls are not drawn;
 * there its floor, its ceiling and the walls beside go on until they are round the camera, so that
 * from anywhere one sees this room and nothing else. `above`: the half of the roof (1 or -1, towards
 * z) the camera is above, which is not drawn either: the other half goes on over the ridge.
 */
export function shell(
  plan: BuildingPlan,
  room: Room,
  eye: { x: number; y: number; z: number },
  past: ReadonlySet<string>,
  above: number,
  hull: { x: number; z: number },
): Face[] {
  const t = Math.max(...plan.walls.map((w) => w.t)) / 2;
  const thin = Math.min(...plan.walls.map((w) => w.t)) / 2;
  // On an open side the picture starts at the inside of the wall, and so does this.
  const edge = (at: number, side: string, end: number) =>
    past.has(side) && Math.abs(at) > end - 1e-6 ? at - Math.sign(at) * t : at;
  const [x0, x1] = [edge(room.x - room.hx, 'x-', hull.x), edge(room.x + room.hx, 'x+', hull.x)];
  const [z0, z1] = [edge(room.z - room.hz, 'z-', hull.z), edge(room.z + room.hz, 'z+', hull.z)];
  // A wall the camera comes up to moves off before it, from where it stands on: nothing jumps.
  const off = (side: string, at: number, eye: number, end: number, k: number) => {
    if (!past.has(side)) return at;
    const s = side.endsWith('+') ? 1 : -1;
    const half = (k > end - 1e-6 ? t : thin) + OFF;
    return s * Math.min(k - half + GIVES * Math.max(0, s * eye - k + LENS), s * eye + PAST);
  };
  const X0 = off('x-', x0, eye.x, hull.x, room.hx - room.x);
  const X1 = off('x+', x1, eye.x, hull.x, room.x + room.hx);
  const Z0 = off('z-', z0, eye.z, hull.z, room.hz - room.z);
  const Z1 = off('z+', z1, eye.z, hull.z, room.z + room.hz);
  const [ridge, slope] = [underRoof(plan, 0), underRoof(plan, 0) - underRoof(plan, 1)];
  const top = (z: number) => ridge - slope * (above * z > 0 ? -Math.abs(z) : Math.abs(z));
  const { floor } = plan;
  const out: Face[] = [];
  const face = (kind: Solid['kind'], n: P3, at: P3[]) => out.push({ kind, n, at, to: lies(n, at) });
  const low = (a: number, b: number, c: number, d: number) => {
    if (b - a > 1e-6 && d - c > 1e-6)
      face(
        'floor',
        [0, 1, 0],
        [
          [a, floor + OFF, c],
          [b, floor + OFF, c],
          [b, floor + OFF, d],
          [a, floor + OFF, d],
        ],
      );
  };
  // The floor round the one that is there.
  if (z0 - Z0 > 1e-6) low(X0, X1, Z0, z0 + LAP);
  if (Z1 - z1 > 1e-6) low(X0, X1, z1 - LAP, Z1);
  if (x0 - X0 > 1e-6) low(X0, x0 + LAP, z0, z1);
  if (X1 - x1 > 1e-6) low(x1 - LAP, X1, z0, z1);
  // The ceiling, in its two halves.
  const long = Math.hypot(1, slope);
  const high = (a: number, b: number, c: number, d: number) => {
    if (b - a < 1e-6 || d - c < 1e-6) return;
    const up = (top(d) - top(c)) / (d - c);
    face(
      'roof',
      [0, -1 / long, up / long],
      [
        [a, top(c) - OFF, c],
        [b, top(c) - OFF, c],
        [b, top(d) - OFF, d],
        [a, top(d) - OFF, d],
      ],
    );
  };
  for (const [c, d] of [
    [Math.min(Z0, 0), Math.min(Z1, 0)],
    [Math.max(Z0, 0), Math.max(Z1, 0)],
  ] as const) {
    const swapped = above * (c + d) > 0;
    if (swapped) high(X0, X1, c, d);
    else {
      // The roof itself is there above the room.
      const [e, f] = [Math.min(Math.max(z0, c), d), Math.max(Math.min(z1, d), c)];
      high(X0, X1, c, e);
      high(X0, X1, f, d);
      high(X0, x0, e, f);
      high(x1, X1, e, f);
    }
  }
  // Its rafters as well, each in its place: what the built ones leave.
  const [step, first] = spaced(room);
  for (let k = Math.ceil((X0 - first) / step); first + k * step < X1; k++) {
    const x = first + k * step;
    const tucked = drawnUp(plan, x, eye);
    if (hung(tucked) <= 0) continue;
    const here = x > x0 - 1e-6 && x < x1 + 1e-6;
    for (const s of [-1, 1]) {
      const [c, d] =
        s < 0
          ? [Math.min(Z0, -RIDGE.w / 2), Math.min(Z1, -RIDGE.w / 2)]
          : [Math.max(Z0, RIDGE.w / 2), Math.max(Z1, RIDGE.w / 2)];
      const [e, f] = [Math.min(Math.max(z0, c), d), Math.max(Math.min(z1, d), c)];
      for (const [a, b] of here && above !== s
        ? ([
            [c, e],
            [f, d],
          ] as const)
        : ([[c, d]] as const)) {
        if (b - a < 1e-3) continue;
        const up = (top(b) - top(a)) / (b - a);
        const under = (z: number) => top(z) - (RAFTER.h + 0.007) * hung(tucked);
        const wide = (RAFTER.w / 2) * narrowed(tucked);
        const [l, r] = [x - wide, x + wide];
        face(
          'trim',
          [0, -1 / long, up / long],
          [
            [l, under(a), a],
            [r, under(a), a],
            [r, under(b), b],
            [l, under(b), b],
          ],
        );
        for (const [u, n] of [
          [l, -1],
          [r, 1],
        ] as const)
          face(
            'trim',
            [n, 0, 0],
            [
              [u, under(a), a],
              [u, under(b), b],
              [u, top(b), b],
              [u, top(a), a],
            ],
          );
      }
    }
  }
  // And the beam they meet at.
  if (Z0 < 0 && Z1 > 0)
    for (const [a, b] of [
      [X0, x0],
      [x1, X1],
    ] as const) {
      if (b - a < 1e-3) continue;
      const [lo, hi, w] = [ridge - RIDGE.h - 0.02, ridge - 0.02, RIDGE.w / 2];
      face(
        'trim',
        [0, -1, 0],
        [
          [a, lo, -w],
          [b, lo, -w],
          [b, lo, w],
          [a, lo, w],
        ],
      );
      for (const s of [-1, 1])
        face(
          'trim',
          [0, 0, s],
          [
            [a, lo, s * w],
            [b, lo, s * w],
            [b, hi, s * w],
            [a, hi, s * w],
          ],
        );
    }
  // The walls beside, and one behind the camera.
  for (const s of [-1, 1]) {
    const [kindX, kindZ] = (
      [
        [s > 0 ? x1 : x0, hull.x],
        [s > 0 ? z1 : z0, hull.z],
      ] as const
    ).map(([at, end]) => (Math.abs(at) < end - t - 1e-6 ? 'inner' : 'wall')) as [
      Solid['kind'],
      Solid['kind'],
    ];
    const gone = past.has(s > 0 ? 'x+' : 'x-');
    // Right before the wall it goes on from, whichever that is: off it, its boards would not meet.
    const half = (k: Solid['kind']) => (k === 'inner' ? thin : t) + OFF;
    const x = gone ? (s > 0 ? X1 : X0) : (s > 0 ? x1 : x0) - s * half(kindX);
    const cuts = [...new Set([Z0, z0, 0, z1, Z1])].filter((z) => z >= Z0 && z <= Z1);
    cuts.sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      const [c, d] = [cuts[i - 1]!, cuts[i]!];
      const there = !gone && c >= z0 - 1e-6 && d <= z1 + 1e-6;
      if (there && above * (c + d) <= 0) continue;
      const from = (z: number) => (there ? underRoof(plan, z) - 0.05 : floor);
      face(
        kindX,
        [-s, 0, 0],
        [
          [x, from(c), c],
          [x, from(d), d],
          [x, top(d), d],
          [x, top(c), c],
        ],
      );
    }
    const open = past.has(s > 0 ? 'z+' : 'z-');
    const z = open ? (s > 0 ? Z1 : Z0) : (s > 0 ? z1 : z0) - s * half(kindZ);
    // Above the wall that is there as well, if its half of the roof is not.
    const over = underRoof(plan, z) - 0.05;
    for (const [a, b, from] of open
      ? ([[X0, X1, floor]] as const)
      : ([
          [X0, x0, floor],
          [x1, X1, floor],
          [x0, above === s ? x1 : x0, over],
        ] as const))
      if (b - a > 1e-6)
        face(
          kindZ,
          [0, 0, -s],
          [
            [a, from, z],
            [b, from, z],
            [b, top(z), z],
            [a, top(z), z],
          ],
        );
  }
  return out;
}

/**
 * What slides over the doorways and windows of a wall as the camera comes up to it: where the wall goes,
 * they would be gone in one picture. From the far side of each, as far as the camera is; seen almost
 * along the wall that is a narrow strip.
 */
export function leaves(
  plan: BuildingPlan,
  room: Room,
  eye: { x: number; z: number },
  who: { x: number; z: number },
  past: ReadonlySet<string>,
  hull: { x: number; z: number },
): Face[] {
  const out: Face[] = [];
  for (const axis of ['x', 'z'] as const)
    for (const s of [1, -1] as const) {
      if (past.has(axis + (s > 0 ? '+' : '-'))) continue;
      const other = axis === 'x' ? 'z' : 'x';
      const k = s * room[axis] + (axis === 'x' ? room.hx : room.hz);
      const near = Math.min(1, (s * eye[axis] - k + LENS + SHUTS) / SHUTS);
      if (near < 1e-6) continue;
      for (const w of plan.walls) {
        const [p, q] = [
          { x: w.from[0], z: w.from[1] },
          { x: w.to[0], z: w.to[1] },
        ];
        if (Math.abs(p[axis] - s * k) > 1e-6 || Math.abs(q[axis] - s * k) > 1e-6) continue;
        const at = s * (k - w.t / 2 - OFF);
        const way = Math.sign(q[other] - p[other]);
        for (const o of w.openings ?? []) {
          const mid = p[other] + way * o.at;
          if (Math.abs(mid - room[other]) > (axis === 'x' ? room.hz : room.hx)) continue;
          const to = Math.hypot(who[axis] - s * k, who[other] - mid);
          const share = near * Math.min(1, Math.max(0, (to - o.w / 2) / INTO));
          if (share <= 0) continue;
          const far = eye[other] > mid ? -1 : 1;
          const a = mid + (far * o.w) / 2;
          const b = a - far * o.w * share;
          const [lo, hi] = [plan.floor + o.sill, plan.floor + o.top];
          out.push({
            kind: k > hull[axis] - 1e-6 ? 'wall' : 'inner',
            n: axis === 'x' ? [-s, 0, 0] : [0, 0, -s],
            at: (
              [
                [a, lo],
                [b, lo],
                [b, hi],
                [a, hi],
              ] as const
            ).map(([u, y]): P3 => (axis === 'x' ? [at, y, u] : [u, y, at])),
          });
        }
      }
    }
  return out;
}

/** The part of a flat piece where a·p >= d. */
function clip(at: readonly P3[], a: P3, d: number): P3[] {
  const off = at.map((p) => a[0] * p[0] + a[1] * p[1] + a[2] * p[2] - d);
  const out: P3[] = [];
  at.forEach((p, i) => {
    const j = (i + 1) % at.length;
    if (off[i]! >= 0) out.push(p);
    if (off[i]! >= 0 !== off[j]! >= 0) {
      const t = off[i]! / (off[i]! - off[j]!);
      out.push([0, 1, 2].map((k) => p[k]! + (at[j]![k]! - p[k]!) * t) as unknown as P3);
    }
  });
  return out.length > 2 ? out : [];
}

/** In front of the eye at least (m). */
const LEAST = 0.02;
/**
 * How far behind the start of the picture what lies before it is set (m). What is in between shows,
 * as a stripe where one looks along the plane.
 */
const BEHIND = 0.0002;
/** A side of a building the camera is outside of: outside is where x·a + z·b > k. */
export type Side = readonly [a: number, b: number, k: number];
/** Whether all lines of sight, given by the picture's corners, get to a level plane soon enough. */
export function reaches(from: { nx: number; nz: number }, corners: readonly P3[]): boolean {
  return corners.every(([x, , z]) => from.nx * x + from.nz * z > SHALLOW);
}
export const lies = (n: P3, [p]: readonly P3[]) => n[0] * p![0] + n[1] * p![1] + n[2] * p![2];
/** The least share of a line of sight that leads towards the plane. */
const SHALLOW = 0.35;

/**
 * The wood stands where these pieces go on outside the building. Seen from the eye they look the
 * same set back onto a plane in front of all of it (where the picture starts, or right before the
 * lens), and there they are drawn. No line from the eye to one of
 * them goes through the building.
 */
export function setBack(
  faces: readonly Face[],
  eye: { x: number; y: number; z: number },
  at: { n: P3; d: number },
  open: readonly Side[],
): Face[] {
  const { n } = at;
  const e = n[0] * eye.x + n[1] * eye.y + n[2] * eye.z;
  return faces.flatMap((f) => {
    // All on one plane: what hangs under the ceiling a hair before it.
    const d = at.d + (f.kind === 'trim' ? BEHIND : 4 * BEHIND);
    const out: Face[] = [];
    let rest = f.at;
    for (const [a, b, k] of open) {
      const there = clip(rest, [a, 0, b], k);
      const back = clip(there, n, e + LEAST).map((p): P3 => {
        const s = (d - e) / (n[0] * p[0] + n[1] * p[1] + n[2] * p[2] - e);
        return [eye.x + (p[0] - eye.x) * s, eye.y + (p[1] - eye.y) * s, eye.z + (p[2] - eye.z) * s];
      });
      // What is beside the eye or behind it stays where it is.
      const beside = clip(there, [-n[0], -n[1], -n[2]], -e - LEAST);
      for (const part of [back, beside]) if (part.length > 2) out.push({ ...f, at: part });
      rest = clip(rest, [-a, 0, -b], -k);
      if (rest.length < 3) return out;
    }
    return [...out, { ...f, at: rest }];
  });
}
