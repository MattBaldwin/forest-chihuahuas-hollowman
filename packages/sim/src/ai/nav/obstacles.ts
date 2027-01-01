import type { StaticPrimitive } from '../../physics/static-world';

/**
 * A static obstacle's footprint on the ground: a capsule in XZ (a segment `a`–`b` swept by
 * `radius`; a circle when `a` = `b`). Built from any static collider primitive, so trunks, logs,
 * blockers and camp props (#280) all count, whatever adds them to the world's colliders.
 * A box keeps its corners (`square`): cut round, a path led along a nearly square one through
 * them, and whoever took it was held there (#315).
 */
export interface Footprint {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  radius: number;
  /** A box: the way it lies (a unit vector); its ends are square, `radius` past `a` and `b`. */
  square?: { x: number; z: number };
}

/** Rotate (x, y, z) by a unit quaternion. */
function rotate(
  q: { x: number; y: number; z: number; w: number },
  x: number,
  y: number,
  z: number,
): { x: number; y: number; z: number } {
  // v' = v + 2w(q × v) + 2 q × (q × v)
  const cx = q.y * z - q.z * y;
  const cy = q.z * x - q.x * z;
  const cz = q.x * y - q.y * x;
  return {
    x: x + 2 * (q.w * cx + (q.y * cz - q.z * cy)),
    y: y + 2 * (q.w * cy + (q.z * cx - q.x * cz)),
    z: z + 2 * (q.w * cz + (q.x * cy - q.y * cx)),
  };
}

/** How high (m) a hull may stand and still be stepped over: no path leads round it. */
const STEPPED_OVER = 0.3;
/** And how high it may begin and be walked under: a lintel, a roof. */
const WALKED_UNDER = 2;

/**
 * Whether paths go round it: all there is but low hulls, which every walker steps over (#483), and
 * those overhead (#485).
 */
function inTheWay({ shape }: StaticPrimitive): boolean {
  if (shape.type !== 'HULL') return true;
  const ys = shape.points.filter((_, i) => i % 3 === 1);
  return Math.max(...ys) > STEPPED_OVER && Math.min(...ys) < WALKED_UNDER;
}

/** The narrowest box round a hull, seen from above: along one of the ways between its points. */
function hullFootprint(
  points: readonly number[],
  q: { x: number; y: number; z: number; w: number },
  x: number,
  z: number,
): Footprint {
  const at: { x: number; z: number }[] = [];
  for (let i = 0; i < points.length; i += 3)
    at.push(rotate(q, points[i]!, points[i + 1]!, points[i + 2]!));
  let best = { area: Infinity, ux: 1, uz: 0, a0: 0, a1: 0, b0: 0, b1: 0 };
  // Sixteen ways over a quarter turn: within three degrees of the narrowest.
  for (let k = 0; k < 16; k++) {
    const turn = (k * Math.PI) / 32;
    const [ux, uz] = [Math.cos(turn), Math.sin(turn)];
    let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of at) {
      const [a, b] = [p.x * ux + p.z * uz, p.z * ux - p.x * uz];
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      b0 = Math.min(b0, b);
      b1 = Math.max(b1, b);
    }
    const area = (a1 - a0) * (b1 - b0);
    if (area < best.area) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  let { ux, uz } = best;
  const [a, b] = [(best.a0 + best.a1) / 2, (best.b0 + best.b1) / 2];
  const [mx, mz] = [x + a * ux - b * uz, z + a * uz + b * ux];
  let [half, radius] = [(best.a1 - best.a0) / 2, (best.b1 - best.b0) / 2];
  if (half < radius) [half, radius, ux, uz] = [radius, half, -uz, ux];
  const len = half - radius;
  return {
    ax: mx - ux * len,
    az: mz - uz * len,
    bx: mx + ux * len,
    bz: mz + uz * len,
    radius,
    square: { x: ux, z: uz },
  };
}

/** The footprint of one primitive (its shape's axis projected onto the ground). */
export function footprintOf(p: StaticPrimitive): Footprint {
  const q = p.rotation ?? { x: 0, y: 0, z: 0, w: 1 };
  const { x, z } = p.position;
  const s = p.shape;
  if (s.type === 'HULL') return hullFootprint(s.points, q, x, z);
  if (s.type === 'SPHERE') return { ax: x, az: z, bx: x, bz: z, radius: s.radius };
  if (s.type === 'BOX') {
    // Along its longer horizontal side, as wide as the shorter one.
    const alongX = s.halfExtents.x >= s.halfExtents.z;
    const half = alongX ? s.halfExtents.x : s.halfExtents.z;
    const radius = alongX ? s.halfExtents.z : s.halfExtents.x;
    const axis = rotate(q, alongX ? 1 : 0, 0, alongX ? 0 : 1);
    const h = Math.hypot(axis.x, axis.z) || 1;
    const len = Math.max(0, half - radius);
    return {
      ax: x - (axis.x / h) * len,
      az: z - (axis.z / h) * len,
      bx: x + (axis.x / h) * len,
      bz: z + (axis.z / h) * len,
      radius,
      square: { x: axis.x / h, z: axis.z / h },
    };
  }
  // Capsules and cylinders lie along their local Y.
  const axis = rotate(q, 0, s.halfHeight, 0);
  return { ax: x - axis.x, az: z - axis.z, bx: x + axis.x, bz: z + axis.z, radius: s.radius };
}

/** Squared distance from (px, pz) to the footprint's segment. */
export function distanceSq(f: Footprint, px: number, pz: number): number {
  const dx = f.bx - f.ax;
  const dz = f.bz - f.az;
  const len = dx * dx + dz * dz;
  let t = len > 0 ? ((px - f.ax) * dx + (pz - f.az) * dz) / len : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = f.ax + dx * t - px;
  const ez = f.az + dz * t - pz;
  return ex * ex + ez * ez;
}

/** Whether (px, pz) is within `clearance` of the footprint. */
export function covers(f: Footprint, px: number, pz: number, clearance: number): boolean {
  const reach = f.radius + clearance;
  if (!f.square) return distanceSq(f, px, pz) < reach * reach;
  const x = px - (f.ax + f.bx) / 2;
  const z = pz - (f.az + f.bz) / 2;
  const len = Math.hypot(f.bx - f.ax, f.bz - f.az);
  // The way the box lies.
  const ux = f.square.x;
  const uz = f.square.z;
  const along = Math.max(0, Math.abs(x * ux + z * uz) - len / 2 - f.radius);
  const across = Math.max(0, Math.abs(x * uz - z * ux) - f.radius);
  return along * along + across * across < clearance * clearance;
}

/**
 * Footprints bucketed on a coarse grid, so a cell asks only about obstacles near it. Built once
 * per sim from the static colliders (a forest's worth takes a few milliseconds).
 */
export class FootprintIndex {
  private readonly buckets = new Map<number, Footprint[]>();
  /** Bucket size, metres. */
  private readonly size: number;

  constructor(primitives: readonly StaticPrimitive[], size = 8) {
    this.size = size;
    for (const p of primitives) if (inTheWay(p)) this.add(footprintOf(p));
  }

  add(f: Footprint): void {
    // A box's corner lies further off than its radius.
    const r = f.square ? f.radius * Math.SQRT2 : f.radius;
    const x0 = Math.floor((Math.min(f.ax, f.bx) - r) / this.size);
    const x1 = Math.floor((Math.max(f.ax, f.bx) + r) / this.size);
    const z0 = Math.floor((Math.min(f.az, f.bz) - r) / this.size);
    const z1 = Math.floor((Math.max(f.az, f.bz) + r) / this.size);
    for (let bx = x0; bx <= x1; bx++) {
      for (let bz = z0; bz <= z1; bz++) {
        const key = bucketKey(bx, bz);
        let list = this.buckets.get(key);
        if (!list) this.buckets.set(key, (list = []));
        list.push(f);
      }
    }
  }

  /** Whether (x, z) is within `clearance` of any obstacle. */
  blocked(x: number, z: number, clearance: number): boolean {
    const list = this.buckets.get(bucketKey(Math.floor(x / this.size), Math.floor(z / this.size)));
    if (!list) return false;
    return list.some((f) => covers(f, x, z, clearance));
  }
}

function bucketKey(bx: number, bz: number): number {
  return (bx + 32768) * 65536 + (bz + 32768);
}
