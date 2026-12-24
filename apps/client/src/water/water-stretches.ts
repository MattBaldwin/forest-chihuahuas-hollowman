/**
 * Where water sounds from (#242). Every watercourse is cut into stretches: its shallow and deep
 * sections (`waterSections`, the same split worldgen and the sim use), each split into pieces of
 * at most a set length. A stretch is a short polyline on the water surface; a sound placed on it
 * stands at the stretch's point nearest the listener, so walking along a bank the sound walks
 * with you instead of jumping between fixed points. Pure functions of `WorldData`.
 */
import type { WaterFeature } from '@fch/content';
import { waterSections, type TerrainFeature, type WorldData } from '@fch/worldgen';

export interface WaterStretch {
  featureId: number;
  /** A deep (unfordable) section. */
  deep: boolean;
  /** The polyline on the water surface: x, surface height and z per point. */
  xs: Float64Array;
  ys: Float64Array;
  zs: Float64Array;
  /** Bounds on the ground plane, for quick culling. */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** A point on a stretch: its position and horizontal distance² from the query point. */
export interface StretchPoint {
  x: number;
  y: number;
  z: number;
  d2: number;
}

interface Pt {
  x: number;
  y: number;
  z: number;
}

function section(feature: TerrainFeature, from: number, to: number, joinNext: boolean): Pt[] {
  const pts = feature.points;
  const n = pts.length;
  const out: Pt[] = [];
  for (let i = from; ; i = (i + 1) % n) {
    const p = pts[i]!;
    out.push({ x: p.x, y: p.level, z: p.z });
    if (i === to) break;
  }
  // The segment from a section's last vertex to the next section's first belongs to this one,
  // so the stretches of a watercourse join without a gap.
  if (joinNext && n > 1) {
    const p = pts[(to + 1) % n]!;
    out.push({ x: p.x, y: p.level, z: p.z });
  }
  return out;
}

/** Cut a polyline into pieces no longer than `maxLength` (pieces share their end points). */
function split(points: readonly Pt[], maxLength: number): Pt[][] {
  if (points.length < 2) return [points.slice()];
  // Subdivide long segments first, so a piece can end between two vertices.
  const fine: Pt[] = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (maxLength / 2)));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      fine.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  const pieces: Pt[][] = [];
  let piece: Pt[] = [fine[0]!];
  let length = 0;
  for (let i = 1; i < fine.length; i++) {
    const a = fine[i - 1]!;
    const b = fine[i]!;
    const step = Math.hypot(b.x - a.x, b.z - a.z);
    if (length + step > maxLength + 1e-6 && piece.length > 1) {
      pieces.push(piece);
      piece = [a];
      length = 0;
    }
    piece.push(b);
    length += step;
  }
  pieces.push(piece);
  return pieces;
}

function stretch(featureId: number, deep: boolean, pts: readonly Pt[]): WaterStretch {
  const xs = new Float64Array(pts.length);
  const ys = new Float64Array(pts.length);
  const zs = new Float64Array(pts.length);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  pts.forEach((p, i) => {
    xs[i] = p.x;
    ys[i] = p.y;
    zs[i] = p.z;
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  });
  return { featureId, deep, xs, ys, zs, minX, maxX, minZ, maxZ };
}

/**
 * The world's water as stretches of at most `maxLength` metres: every section of every feature
 * of the given types. A bog (one point) is one stretch.
 */
export function waterStretches(
  world: Pick<WorldData, 'features'>,
  features: readonly WaterFeature[],
  maxLength: number,
): WaterStretch[] {
  const out: WaterStretch[] = [];
  for (const f of world.features) {
    if (!(features as readonly string[]).includes(f.type) || f.points.length === 0) continue;
    const sections =
      f.type === 'STREAM' ? waterSections(f) : [{ from: 0, to: f.points.length - 1, deep: false }];
    sections.forEach((s, k) => {
      // An open watercourse ends at its last vertex; a closed one's last section wraps into its
      // first, and a closed loop that is all one section closes on itself.
      const single = f.closed && sections.length === 1;
      const joinNext = f.closed ? !single : k < sections.length - 1;
      const pts = section(f, s.from, s.to, joinNext);
      if (single && pts.length > 1) pts.push({ ...pts[0]! });
      for (const piece of split(pts, maxLength)) out.push(stretch(f.id, s.deep, piece));
    });
  }
  return out;
}

/** The point of `s` nearest (x, z) on the ground plane, written into `out`. */
export function nearestOnStretch(
  s: WaterStretch,
  x: number,
  z: number,
  out: StretchPoint,
): StretchPoint {
  const n = s.xs.length;
  out.x = s.xs[0]!;
  out.y = s.ys[0]!;
  out.z = s.zs[0]!;
  out.d2 = (out.x - x) ** 2 + (out.z - z) ** 2;
  for (let i = 1; i < n; i++) {
    const ax = s.xs[i - 1]!;
    const az = s.zs[i - 1]!;
    const dx = s.xs[i]! - ax;
    const dz = s.zs[i]! - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
    const px = ax + dx * t;
    const pz = az + dz * t;
    const d2 = (px - x) ** 2 + (pz - z) ** 2;
    if (d2 < out.d2) {
      out.x = px;
      out.z = pz;
      out.y = s.ys[i - 1]! + (s.ys[i]! - s.ys[i - 1]!) * t;
      out.d2 = d2;
    }
  }
  return out;
}

const scratch: StretchPoint = { x: 0, y: 0, z: 0, d2: 0 };

/**
 * The `count` stretches nearest (x, z) within `radius` metres, nearest first, written into `out`
 * (indices into `stretches`). Returns how many were found. Allocates nothing.
 */
export function nearestStretches(
  stretches: readonly WaterStretch[],
  x: number,
  z: number,
  radius: number,
  count: number,
  out: Int32Array,
  dist2: Float64Array,
): number {
  let found = 0;
  const r2 = radius * radius;
  for (let i = 0; i < stretches.length; i++) {
    const s = stretches[i]!;
    // Distance to the bounds first: most stretches are far away.
    const bx = x < s.minX ? s.minX - x : x > s.maxX ? x - s.maxX : 0;
    const bz = z < s.minZ ? s.minZ - z : z > s.maxZ ? z - s.maxZ : 0;
    const b2 = bx * bx + bz * bz;
    if (b2 > r2 || (found === count && b2 >= dist2[count - 1]!)) continue;
    const d2 = nearestOnStretch(s, x, z, scratch).d2;
    if (d2 > r2 || (found === count && d2 >= dist2[count - 1]!)) continue;
    // Insertion into the sorted top `count`.
    let j = found < count ? found++ : count - 1;
    while (j > 0 && dist2[j - 1]! > d2) {
      dist2[j] = dist2[j - 1]!;
      out[j] = out[j - 1]!;
      j--;
    }
    dist2[j] = d2;
    out[j] = i;
  }
  return found;
}
