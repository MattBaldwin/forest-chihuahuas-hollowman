import { createNoise } from '@fch/worldgen';

/**
 * Where everything in the look trial (#315) stands: one composed view from the camp down a trail
 * to a lookout tower. Metres, the game's axes (-Z ahead of the spawn, +X right). Pure data and
 * maths, no renderer.
 */
export interface Spot {
  x: number;
  z: number;
}

/** The trail's centre line, from behind the camp to the foot of the tower's stairs. */
const TRAIL: readonly (readonly [number, number])[] = [
  [-1.5, 30],
  [0.4, 22],
  [2.4, 14],
  [2.7, 6],
  [2.2, 0],
  [1.6, -5],
  [0.5, -10.5],
  [0.6, -16.5],
  [2.6, -23],
  [4.6, -30],
  [4.2, -38],
  [1.6, -46],
  [-0.8, -54],
  [-1.2, -62],
  [0.9, -69],
  [3, -73.6],
];
export const TOWER: Spot = { x: -0.6, z: -78 };
/** The foot of the tower's stairs. */
export const STAIRS: Spot = { x: 3, z: -74.2 };
/** The hollowed campsite's clearing beside the trail. */
export const CAMPSITE = { x: 7.6, z: -18.5, r: 4.4 } as const;
/** The row of chairs beside the trail. */
export const CHAIRS = { x: 4.7, z: -14.4, r: 1.9 } as const;
/** Where the standing Hollowed waits at the bend. Nothing left behind may hide it from the way. */
export const STANDING = { x: -1.75, z: -19.4 } as const;
/** The cabin to go into (#485): where its middle stands, its front to the trail, and its level ground. */
export const CABIN_AT = { x: -9, z: -51, yaw: 1.43, r: 6.7 } as const;
export const CAMP = { x: 0.8, z: 0.5, r: 7.5 } as const;
/** Places daylight doesn't reach: x, z, radius, how dark (0..1). */
export const DARK_PLACES: readonly (readonly [number, number, number, number])[] = [
  [-12.5, -25, 10, 1],
  [13.5, -30, 9.5, 1],
  [-19, 0, 11, 1],
  [20, -7, 10, 1],
  [-14, 20, 10, 0.9],
  [17, 18, 10, 0.9],
  [-10, -15.5, 6.5, 1],
];

function catmull(points: readonly (readonly [number, number])[], step: number): Spot[] {
  const out: Spot[] = [];
  const at = (i: number) => points[Math.min(points.length - 1, Math.max(0, i))]!;
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const n = Math.max(1, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const f = (a: number) =>
        0.5 *
        (2 * p1[a]! +
          (p2[a]! - p0[a]!) * t +
          (2 * p0[a]! - 5 * p1[a]! + 4 * p2[a]! - p3[a]!) * t * t +
          (3 * p1[a]! - p0[a]! - 3 * p2[a]! + p3[a]!) * t * t * t);
      out.push({ x: f(0), z: f(1) });
    }
  }
  const last = points[points.length - 1]!;
  out.push({ x: last[0], z: last[1] });
  return out;
}

export const TRAIL_LINE: readonly Spot[] = catmull(TRAIL, 0.7);

/** Where something heavy was dragged, from the camp to the campsite with the chairs. */
const DRAG_LINE = catmull(
  [
    [3.9, 9],
    [3.3, 5.4],
    [1.5, 2.3],
    [1.25, -1.2],
    [1.75, -4.6],
    [0.35, -8.2],
    [0.75, -11.6],
    [2.6, -13.6],
    [5.4, -15.6],
  ],
  0.3,
);

/** Where the marks and what is `1.5` metres from them end. */
const DRAG_BOX = {
  x0: Math.min(...DRAG_LINE.map((p) => p.x)) - 1.5,
  x1: Math.max(...DRAG_LINE.map((p) => p.x)) + 1.5,
  z0: Math.min(...DRAG_LINE.map((p) => p.z)) - 1.5,
  z1: Math.max(...DRAG_LINE.map((p) => p.z)) + 1.5,
};

/** Which side of the drag marks' middle a point is on, and how far: metres, at most 1.5. */
export function dragOffset(x: number, z: number): number {
  let best = 1.5;
  if (x < DRAG_BOX.x0 || x > DRAG_BOX.x1 || z < DRAG_BOX.z0 || z > DRAG_BOX.z1) return best;
  let side = 1;
  for (let i = 0; i < DRAG_LINE.length - 1; i++) {
    const a = DRAG_LINE[i]!;
    const b = DRAG_LINE[i + 1]!;
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const [px, pz] = [x - a.x, z - a.z];
    const t = Math.min(1, Math.max(0, (px * dx + pz * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(px - dx * t, pz - dz * t);
    if (d >= best) continue;
    best = d;
    side = px * dz - pz * dx < 0 ? -1 : 1;
  }
  return best * side;
}

const TRAIL_X = Float64Array.from(TRAIL_LINE, (p) => p.x);
const TRAIL_Z = Float64Array.from(TRAIL_LINE, (p) => p.z);
/** The lowest and highest z of the line before a point of it, and from there on. */
const span = (from: number, to: number) => {
  const z = TRAIL_Z.subarray(from, to);
  return [Math.min(...z), Math.max(...z)] as const;
};
const BEFORE = TRAIL_LINE.map((_, i) => span(0, i + 1));
const AFTER = TRAIL_LINE.map((_, i) => span(i, TRAIL_LINE.length));

/** Distance to the trail's centre line. */
export function trailDistance(x: number, z: number): number {
  const last = TRAIL_Z.length - 1;
  // It runs along z: from about where it passes, both ways, until all that is left is too far off.
  const along = (z - TRAIL_Z[0]!) / (TRAIL_Z[last]! - TRAIL_Z[0]!);
  const from = Math.min(last - 1, Math.max(0, Math.floor(along * last)));
  let best = Infinity;
  for (const step of [1, -1] as const)
    for (let i = step > 0 ? from : from - 1; i >= 0 && i < last; i += step) {
      const [z0, z1] = step > 0 ? AFTER[i]! : BEFORE[i + 1]!;
      const off = Math.max(z0 - z, z - z1);
      if (off > 0 && off * off > best * 1.000001) break;
      const ax = TRAIL_X[i]!;
      const az = TRAIL_Z[i]!;
      const dx = TRAIL_X[i + 1]! - ax;
      const dz = TRAIL_Z[i + 1]! - az;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const d = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2;
      if (d < best) best = d;
    }
  return Math.sqrt(best);
}

export const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const noise = createNoise('look-trial/ground');
/** Broad noise, about -1..1, `size` metres across. */
export const rough = (x: number, z: number, size: number): number => noise.at(x / size, z / size);

/** How far `p` is from a box round `at`, half `w` by `d` and turned as it is (m). */
export function offBox(at: Spot & { yaw: number }, w: number, d: number, p: Spot): number {
  const [x, z, c, s] = [p.x - at.x, p.z - at.z, Math.cos(at.yaw), Math.sin(at.yaw)];
  const [u, v] = [Math.abs(x * c - z * s) - w, Math.abs(x * s + z * c) - d];
  return Math.hypot(Math.max(0, u), Math.max(0, v));
}

/** How much a point belongs to a cleared place (1 inside, easing to 0 over `soft` metres). */
export function clearing(x: number, z: number, c: Spot & { r: number }, soft = 3): number {
  const d = Math.hypot(x - c.x, z - c.z);
  // Further out or in than its edge ever wanders.
  if (d > c.r + soft * 0.5 + 1.5) return 0;
  if (d < c.r - soft * 0.5 - 1.5) return 1;
  const wobble = rough(x + 31, z - 17, 2.6) * 0.7;
  return 1 - smooth(c.r - soft * 0.5, c.r + soft * 0.5, d + wobble);
}

/**
 * How far the way has closed in at a point (m on either side): nothing round the camp, then a
 * footpath of uneven width, down to under half as wide.
 */
export function closing(x: number, z: number): number {
  const out = 1 - Math.max(clearing(x, z, CAMP, 7), clearing(x, z, CHAIRS, 5));
  return out * (0.42 + 0.3 * rough(x - 5, z + 60, 5));
}

/** 1 on the worn earth of the trail and the fireside, 0 off it, with a ragged edge. */
export function worn(x: number, z: number, d = trailDistance(x, z)): number {
  const wobble = rough(x, z, 1.7) * 0.32 + rough(x, z, 0.6) * 0.12;
  const trail = 1 - smooth(0.75, 1.55, d + wobble + closing(x, z));
  const fire = 1 - smooth(2.2, 4.4, Math.hypot(x * 0.9, z) + wobble * 2.2);
  const site = 0.75 * (1 - smooth(1.6, 3.6, Math.hypot(x - 6.6, z + 17.4) + wobble * 2));
  const chairs = 0.7 * (1 - smooth(1, 2.3, Math.hypot(x - CHAIRS.x, z - CHAIRS.z) + wobble * 1.5));
  return Math.max(trail, fire, site, chairs);
}

export function darkness(x: number, z: number): number {
  let out = 0;
  for (const [cx, cz, r, k] of DARK_PLACES) {
    if (Math.abs(x - cx) > r * 1.05 || Math.abs(z - cz) > r * 1.05) continue;
    out = Math.max(out, k * (1 - smooth(r * 0.55, r * 1.05, Math.hypot(x - cx, z - cz))));
  }
  return out;
}

/** The sculpted ground: a worn trail between banks, a flat camp, mounds, the tower's knoll. */
export function groundHeight(x: number, z: number): number {
  const level = clearing(x, z, CABIN_AT, 2.5);
  const h = level < 1 ? natural(x, z) : 0;
  return level > 0 ? h * (1 - level) + CABIN_Y * level : h;
}
function natural(x: number, z: number): number {
  const d = trailDistance(x, z);
  const camp = clearing(x, z, CAMP, 6);
  const site = clearing(x, z, CAMPSITE, 4);
  const flat = Math.max(camp, site);
  // Banks rise beside the trail, more on one side than the other, and fade out at the clearings.
  const along = 0.62 + 0.38 * rough(x * 0.4, z, 9);
  const bank = smooth(1.15, 3.1, d + rough(x, z, 2.2) * 0.35) * along;
  const hills = smooth(6, 26, d) * (0.95 + 0.8 * rough(x, z, 19));
  // A long, easy climb to the tower, and no banks beside it: whoever walks up sees its foot.
  const knoll = 1 - smooth(5, 34, Math.hypot(x - TOWER.x, z - TOWER.z));
  let h = (bank * 0.95 * (1 - 0.75 * smooth(0.08, 0.5, knoll)) + hills) * (1 - flat);
  h += rough(x, z, 4.3) * 0.12 * (1 - camp * 0.8) * smooth(0.6, 2.5, d);
  h -= 0.1 * worn(x, z, d);
  h += 1.9 * knoll;
  // Ground climbs away from the view at the far edge, so the forest closes behind itself.
  h += 5 * smooth(52, 110, Math.hypot(x, z + 25));
  return h;
}
/** As high as the ground is before its door, so the way in is level. */
const CABIN_Y = natural(
  CABIN_AT.x + 5 * Math.sin(CABIN_AT.yaw),
  CABIN_AT.z + 5 * Math.cos(CABIN_AT.yaw),
);
