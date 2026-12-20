import type { Rng } from '@fch/shared';
import { DET_TAU, detCos, detSin, len2 } from '../det-math';
import { waterSections } from '../features';
import { createNoise } from '../noise';
import type { TerrainQueries } from '../queries';
import type { FeatureVertex, Trail } from '../types';

/** Trails leaving the camp (agent's choice: one roughly every 90°). */
export const TRAIL_COUNT = 4;
/** Half the clear width of a trail, in metres (agent's choice). */
export const TRAIL_HALF_WIDTH = 1.5;
/** Spacing of a trail's centre-line vertices, in metres. */
const STEP = 10;
/** How far a trail strays sideways between waypoints, at most. */
const MEANDER = 14;

/**
 * Footpaths from the edge of the camp clearing out through every ring. Each heads outwards on
 * its own bearing and crosses each ring's water belt at the shallow ford closest to that
 * bearing, meandering between, and steps sideways around deep water it would otherwise walk
 * into. Trees, rocks and sites are kept off them (collision-free routes out of camp).
 */
export function planTrails(seed: string, q: TerrainQueries, rng: Rng): Trail[] {
  const world = q.world;
  const zones = world.zones;
  const last = zones[zones.length - 1];
  if (!last) return [];
  const noise = createNoise(`${seed}/trails/meander`);
  const phase = rng.float(0, DET_TAU);
  const trails: Trail[] = [];
  for (let k = 0; k < TRAIL_COUNT; k++) {
    const th = phase + (k * DET_TAU) / TRAIL_COUNT + rng.float(-0.3, 0.3);
    let bx = detCos(th);
    let bz = detSin(th);
    const start = world.campClearingRadius - 4;
    const waypoints: { x: number; z: number }[] = [{ x: bx * start, z: bz * start }];
    for (const zone of zones) {
      const belt = world.features.find(
        (f) => f.ring === zone.ring && f.type === 'STREAM' && f.role === 'BELT',
      );
      if (!belt) continue;
      const ford = nearestFord(belt.points, waterSections(belt), bx, bz);
      if (!ford) continue;
      waypoints.push({ x: ford.x, z: ford.z });
      const d = len2(ford.x, ford.z);
      bx = ford.x / d;
      bz = ford.z / d;
    }
    const end = last.outerRadius - 30;
    waypoints.push({ x: bx * end, z: bz * end });

    const points: { x: number; z: number }[] = [waypoints[0] as { x: number; z: number }];
    for (let w = 0; w + 1 < waypoints.length; w++) {
      const a = waypoints[w] as { x: number; z: number };
      const b = waypoints[w + 1] as { x: number; z: number };
      const len = len2(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.ceil(len / STEP));
      const nx = -(b.z - a.z) / len;
      const nz = (b.x - a.x) / len;
      const amp = Math.min(MEANDER, len * 0.12);
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        let x = a.x + (b.x - a.x) * t;
        let z = a.z + (b.z - a.z) * t;
        if (s < steps) {
          // Meander, fading out at the waypoints.
          const off = noise.fbm(x / 70 + k * 31, z / 70, 2) * amp * 2 * detSin(t * DET_TAU * 0.5);
          x += nx * off;
          z += nz * off;
        }
        // Waypoints too: a ford's centre line can still dip below wading depth.
        const dry = sidestepDeepWater(q, x, z, nx, nz);
        x = dry.x;
        z = dry.z;
        points.push({ x, z });
      }
    }
    trails.push({ id: k, points, halfWidth: TRAIL_HALF_WIDTH });
  }
  return trails;
}

/** The middle of the shallow section of a belt watercourse closest to bearing (bx, bz). */
function nearestFord(
  pts: readonly FeatureVertex[],
  sections: ReturnType<typeof waterSections>,
  bx: number,
  bz: number,
): FeatureVertex | null {
  let best: FeatureVertex | null = null;
  let bestCos = -2;
  const n = pts.length;
  for (const s of sections) {
    if (s.deep) continue;
    const span = s.to >= s.from ? s.to - s.from : s.to + n - s.from;
    const p = pts[(s.from + Math.floor(span / 2)) % n] as FeatureVertex;
    const c = (p.x * bx + p.z * bz) / len2(p.x, p.z);
    if (c > bestCos) {
      bestCos = c;
      best = p;
    }
  }
  return best;
}

function sidestepDeepWater(q: TerrainQueries, x: number, z: number, nx: number, nz: number) {
  if (!q.waterAt(x, z)?.deep) return { x, z };
  for (let d = 4; d <= 48; d += 4) {
    for (const s of [1, -1]) {
      const px = x + nx * d * s;
      const pz = z + nz * d * s;
      if (!q.waterAt(px, pz)?.deep) return { x: px, z: pz };
    }
  }
  return { x, z };
}
