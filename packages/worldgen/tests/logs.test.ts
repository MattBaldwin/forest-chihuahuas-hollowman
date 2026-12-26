import { describe, expect, it } from 'vitest';
import {
  LOG_MAX_GAP,
  LOG_SINK,
  generateWorld,
  logCollider,
  sampleTerrainMesh,
  type Log,
  type WorldData,
} from '../src';
import { FIXTURE_ZONES } from './fixture-zones';

/** The test's own budget (agent's choice, #243): no visible daylight under any log. */
const MAX_GAP_M = 0.06;
const SEEDS = Array.from({ length: 12 }, (_, i) => `logs-${i}`);

const cache = new Map<string, WorldData>();
function world(seed: string): WorldData {
  let w = cache.get(seed);
  if (!w) {
    w = generateWorld({ seed, zones: FIXTURE_ZONES });
    cache.set(seed, w);
  }
  return w;
}

/** A unit vector along the log's axis, from its yaw and pitch. */
function axis(log: Log): { x: number; y: number; z: number } {
  const c = Math.cos(log.pitch);
  return { x: c * Math.cos(log.yaw), y: Math.sin(log.pitch), z: c * Math.sin(log.yaw) };
}

/**
 * Walk the log's underside every 5 cm, end to end, against the drawn ground straight below it:
 * the largest gap (underside above ground) and the deepest cut (ground above underside).
 */
function contact(w: WorldData, log: Log): { gap: number; cut: number; meanCut: number } {
  const d = axis(log);
  const depth = log.radius / Math.cos(log.pitch); // vertical axis → underside
  const steps = Math.ceil(log.length / 0.05);
  let gap = -Infinity;
  let cut = -Infinity;
  let sum = 0;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps - 0.5) * log.length;
    const x = log.x + d.x * t;
    const z = log.z + d.z * t;
    const under = log.y + d.y * t - depth;
    const ground = sampleTerrainMesh(w.heightmap, x, z);
    gap = Math.max(gap, under - ground);
    cut = Math.max(cut, ground - under);
    sum += ground - under;
  }
  return { gap, cut, meanCut: sum / (steps + 1) };
}

describe('deadfall logs rest on the ground (#243)', () => {
  it('never float and never cut in more than their radius, over many seeds', () => {
    let count = 0;
    let worstGap = -Infinity;
    let sloped = 0;
    for (const seed of SEEDS) {
      const w = world(seed);
      expect(w.logs.length, seed).toBeGreaterThan(20);
      for (const log of w.logs) {
        const { gap, cut, meanCut } = contact(w, log);
        expect(gap, `${seed} log at ${log.x.toFixed(1)},${log.z.toFixed(1)}`).toBeLessThanOrEqual(
          MAX_GAP_M,
        );
        expect(cut).toBeLessThanOrEqual(log.radius);
        // Sunk into the litter on average, not perched on top of it.
        expect(meanCut).toBeGreaterThan(0);
        worstGap = Math.max(worstGap, gap);
        if (Math.abs(log.pitch) > 0.05) sloped++;
        count++;
      }
    }
    expect(worstGap).toBeLessThanOrEqual(MAX_GAP_M);
    // Logs follow the slopes they lie on (some pitch is the norm on rolling ground).
    expect(sloped / count).toBeGreaterThan(0.2);
    console.log(
      `logs: ${count} over ${SEEDS.length} seeds, worst gap ${(worstGap * 100).toFixed(1)} cm, ` +
        `${((100 * sloped) / count).toFixed(0)}% pitched over 3°`,
    );
  }, 120_000);

  it('sits logs in the leaf litter, about LOG_SINK of their radius deep', () => {
    const w = world('logs-0');
    const depth = w.logs.map((l) => contact(w, l).meanCut / l.radius).sort((p, q) => p - q);
    const median = depth[Math.floor(depth.length / 2)] as number;
    expect(median).toBeGreaterThan(0.12);
    expect(median).toBeLessThanOrEqual(LOG_SINK + 0.02);
    expect(LOG_SINK).toBeGreaterThanOrEqual(0.15);
    expect(LOG_SINK).toBeLessThanOrEqual(0.3);
    expect(LOG_MAX_GAP).toBeLessThanOrEqual(MAX_GAP_M);
  });

  it('gives the collider the same pitched axis as the log', () => {
    for (const log of world('logs-1').logs) {
      const p = logCollider(log);
      const { x, y, z, w: qw } = p.rotation;
      // Rotate the capsule's local Y axis by the quaternion.
      const ax = 2 * (x * y - qw * z);
      const ay = 1 - 2 * (x * x + z * z);
      const az = 2 * (y * z + qw * x);
      const d = axis(log);
      expect(ax).toBeCloseTo(d.x, 9);
      expect(ay).toBeCloseTo(d.y, 9);
      expect(az).toBeCloseTo(d.z, 9);
      expect(p.position).toEqual({ x: log.x, y: log.y, z: log.z });
      expect(p.shape.type === 'CAPSULE' && p.shape.halfHeight).toBeCloseTo(
        log.length / 2 - log.radius,
        9,
      );
    }
  });

  it('is deterministic per seed', () => {
    // An 8 m grid (#334): the same placement over a quarter of the cells, in half the time.
    const a = generateWorld({ seed: 'logs-repeat', zones: FIXTURE_ZONES, cellSize: 8 });
    const b = generateWorld({ seed: 'logs-repeat', zones: FIXTURE_ZONES, cellSize: 8 });
    expect(a.logs.length).toBeGreaterThan(100);
    expect(b.logs).toEqual(a.logs);
  });
});
