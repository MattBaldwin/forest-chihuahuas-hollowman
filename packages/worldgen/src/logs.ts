import type { Rng } from '@fch/shared';
import { DET_TAU, detCos, detSin, len2 } from './det-math';
import { sampleHeightmap } from './heightmap';
import type { FeatureVertex, Heightmap, Log, TerrainFeature, WorldPrimitive } from './types';

/** Fallen logs scattered across every deadfall feature, lying on the finished ground. */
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
      const length = r.float(3, 8);
      const yaw = r.float(0, DET_TAU);
      // Rest on the higher of the two ends so the log never sinks out of sight.
      const ex = (detCos(yaw) * length) / 2;
      const ez = (detSin(yaw) * length) / 2;
      const ground = Math.max(
        sampleHeightmap(hm, x, z),
        sampleHeightmap(hm, x + ex, z + ez),
        sampleHeightmap(hm, x - ex, z - ez),
      );
      logs.push({ x, y: ground + radius * 0.7, z, yaw, length, radius, featureId: f.id });
    }
  }
  return logs;
}

/**
 * A log as a static capsule collider. The capsule's axis is Y; this rotates it to lie along
 * (cos yaw, 0, sin yaw): a 90° turn about the axis Y × dir = (sin yaw, 0, −cos yaw).
 */
export function logCollider(log: Log): WorldPrimitive {
  const s = Math.SQRT1_2;
  return {
    shape: {
      type: 'CAPSULE',
      halfHeight: Math.max(0.01, log.length / 2 - log.radius),
      radius: log.radius,
    },
    position: { x: log.x, y: log.y, z: log.z },
    rotation: { x: detSin(log.yaw) * s, y: 0, z: -detCos(log.yaw) * s, w: s },
  };
}
