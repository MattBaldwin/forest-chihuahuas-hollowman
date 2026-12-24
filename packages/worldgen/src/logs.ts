import type { Rng } from '@fch/shared';
import { DET_TAU, detAtan, detCos, detSin, len2 } from './det-math';
import { sampleTerrainMesh } from './heightmap';
import type { FeatureVertex, Heightmap, Log, TerrainFeature, WorldPrimitive } from './types';

/** Lies tried per log before it is skipped (each with a new heading and a shorter length). */
const LOG_TRIES = 4;
/** How far a log sinks into the leaf litter along its fitted line, as a fraction of its radius. */
export const LOG_SINK = 0.22;
/** The most a log's underside may ever clear the drawn ground, in metres. */
export const LOG_MAX_GAP = 0.04;
/** The deepest a log may cut into the ground anywhere, as a fraction of its radius. */
const LOG_MAX_CUT = 0.6;
/** The steepest a log may lie along its length (rise over run; 0.55 ≈ 29°). */
const LOG_MAX_GRADE = 0.55;
/** Ground samples along a log at most this far apart, in metres. */
const LOG_SAMPLE_STEP = 0.25;
/** Side samples, as a fraction of the radius either side of the axis. */
const LOG_SIDE = 0.7;

/**
 * Fallen logs scattered across every deadfall feature, resting on the drawn ground: each one
 * pitched along its length to fit the terrain under it and sunk into the leaf litter (#243).
 * Where the ground under a lie is too uneven to rest on (a ridge, a hump, a dip, too steep) the
 * log tries a new heading and a shorter length, and is skipped if none fits. Never floats.
 */
export function placeLogs(features: readonly TerrainFeature[], hm: Heightmap, rng: Rng): Log[] {
  const logs: Log[] = [];
  for (const f of features) {
    if (f.type !== 'DEADFALL') continue;
    const r = rng.fork(`deadfall-${f.id}`);
    const pts = f.points;
    const segs: { a: FeatureVertex; b: FeatureVertex; len: number }[] = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i] as FeatureVertex;
      const b = pts[i + 1] as FeatureVertex;
      const len = len2(b.x - a.x, b.z - a.z);
      segs.push({ a, b, len });
      total += len;
    }
    const count = Math.round(total / 3) + 3;
    for (let k = 0; k < count; k++) {
      let x: number;
      let z: number;
      if (segs.length === 0) {
        const p = pts[0] as FeatureVertex;
        const th = r.float(0, DET_TAU);
        const d = r.float(0, p.core);
        x = p.x + d * detCos(th);
        z = p.z + d * detSin(th);
      } else {
        let at = r.float(0, total);
        let seg = segs[0] as (typeof segs)[number];
        for (const s of segs) {
          seg = s;
          if (at <= s.len) break;
          at -= s.len;
        }
        const t = seg.len > 0 ? Math.min(1, at / seg.len) : 0;
        const dx = seg.len > 0 ? (seg.b.x - seg.a.x) / seg.len : 1;
        const dz = seg.len > 0 ? (seg.b.z - seg.a.z) / seg.len : 0;
        const core = seg.a.core + (seg.b.core - seg.a.core) * t;
        const off = r.float(-1, 1) * core;
        x = seg.a.x + (seg.b.x - seg.a.x) * t - dz * off;
        z = seg.a.z + (seg.b.z - seg.a.z) * t + dx * off;
      }
      const radius = r.float(0.2, 0.42);
      // Up to LOG_TRIES lies (each a new heading and a shorter length) before giving up.
      for (let attempt = 0; attempt < LOG_TRIES; attempt++) {
        const length = r.float(3, 8 - attempt * 1.25);
        const yaw = r.float(0, DET_TAU);
        const log = restLog(hm, x, z, yaw, length, radius);
        if (log) {
          logs.push({ ...log, featureId: f.id });
          break;
        }
      }
    }
  }
  return logs;
}

/**
 * Fit a log of `hLength` horizontal metres, centred on (x, z) and heading `yaw`, to the drawn
 * ground: a least-squares line through the ground along its axis gives the pitch, then the log
 * is set `LOG_SINK`·radius below that line, raised only as far as needed to keep its underside
 * within `LOG_MAX_GAP` of the ground everywhere (axis and both flanks). Null if that would cut
 * it more than `LOG_MAX_CUT`·radius into the ground somewhere, or the grade is too steep.
 */
function restLog(
  hm: Heightmap,
  x: number,
  z: number,
  yaw: number,
  hLength: number,
  radius: number,
): Omit<Log, 'featureId'> | null {
  const dx = detCos(yaw);
  const dz = detSin(yaw);
  const n = Math.max(2, Math.ceil(hLength / LOG_SAMPLE_STEP)) + 1;
  const s: number[] = [];
  const g: number[] = [];
  let sMean = 0;
  let gMean = 0;
  for (let i = 0; i < n; i++) {
    const si = (i / (n - 1) - 0.5) * hLength;
    const gi = sampleTerrainMesh(hm, x + dx * si, z + dz * si);
    s.push(si);
    g.push(gi);
    sMean += si;
    gMean += gi;
  }
  sMean /= n;
  gMean /= n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const ds = (s[i] as number) - sMean;
    sxx += ds * ds;
    sxy += ds * ((g[i] as number) - gMean);
  }
  const grade = sxy / sxx;
  if (Math.abs(grade) > LOG_MAX_GRADE) return null;
  // Vertical depth from the axis down to the log's surface: under the axis (radius·k) and under
  // each flank, LOG_SIDE·radius to the side (`flank`). k turns a depth across the tilted axis
  // into a vertical one.
  const k = Math.sqrt(1 + grade * grade);
  const side = radius * LOG_SIDE;
  const flank = Math.sqrt(radius * radius - side * side) * k;
  // For each ground sample, the centre height (at s = 0) that would put the log's surface exactly
  // on it. The centre may sit at most LOG_MAX_GAP above the lowest of these (no daylight under
  // the log anywhere) and at most LOG_MAX_CUT·radius below the highest (no deep cut).
  let lo = Infinity;
  let hi = -Infinity;
  const fit = (gi: number, si: number, depth: number) => {
    const c = gi + depth - grade * si;
    if (c < lo) lo = c;
    if (c > hi) hi = c;
  };
  for (let i = 0; i < n; i++) {
    const si = s[i] as number;
    fit(g[i] as number, si, radius * k);
    for (const o of [-side, side]) {
      // The ground beside the axis, under the log's flank.
      const px = x + dx * si - dz * o;
      const pz = z + dz * si + dx * o;
      fit(sampleTerrainMesh(hm, px, pz), si, flank);
    }
  }
  const target = gMean - grade * sMean + radius * k - LOG_SINK * radius;
  const y = Math.min(target, lo + LOG_MAX_GAP);
  if (hi - y > LOG_MAX_CUT * radius) return null;
  return { x, y, z, yaw, pitch: detAtan(grade), length: hLength * k, radius };
}

/**
 * A log as a static capsule collider. The capsule's axis is Y; this rotates it to lie along
 * dir = (cos pitch·cos yaw, sin pitch, cos pitch·sin yaw): a turn of θ = 90° − pitch about the
 * axis Y × dir, normalised to (sin yaw, 0, −cos yaw). With pitch 0 that is the plain 90° turn.
 */
export function logCollider(log: Log): WorldPrimitive {
  // cos θ = sin pitch; the half-angle identities give sin(θ/2) and cos(θ/2) exactly.
  const cosT = detSin(log.pitch);
  const s = Math.sqrt((1 - cosT) / 2);
  const c = Math.sqrt((1 + cosT) / 2);
  return {
    shape: {
      type: 'CAPSULE',
      halfHeight: Math.max(0.01, log.length / 2 - log.radius),
      radius: log.radius,
    },
    position: { x: log.x, y: log.y, z: log.z },
    rotation: { x: detSin(log.yaw) * s, y: 0, z: -detCos(log.yaw) * s, w: c },
  };
}
