import { describe, expect, it } from 'vitest';
import {
  CAMP_CLEARING_RADIUS,
  DEEP_WATER_DEPTH,
  FEATURE_TYPES,
  RIM_HEIGHT,
  TerrainQueries,
  generateWorld,
  waterSections,
  worldColliders,
  worldFingerprint,
  type TerrainFeature,
  type WorldData,
} from '../src';
import { FIXTURE_ZONES } from './fixture-zones';

const cache = new Map<string, WorldData>();
function world(seed: string): WorldData {
  let w = cache.get(seed);
  if (!w) {
    w = generateWorld({ seed, zones: FIXTURE_ZONES });
    cache.set(seed, w);
  }
  return w;
}

/** A feature's centre-line vertices. */
function centreLine(f: TerrainFeature): { x: number; z: number; i: number }[] {
  return f.points.map((p, i) => ({ x: p.x, z: p.z, i }));
}

describe('generateWorld', () => {
  it('is deterministic: the same seed gives the same world, bit for bit', () => {
    // An 8 m grid (#334): the same generator, a quarter of the cells. The default grid's output
    // is pinned run to run by the golden fingerprint below.
    const a = generateWorld({ seed: 'repeat', zones: FIXTURE_ZONES, cellSize: 8 });
    const b = generateWorld({ seed: 'repeat', zones: [...FIXTURE_ZONES].reverse(), cellSize: 8 });
    expect(worldFingerprint(a)).toBe(worldFingerprint(b));
    expect(Array.from(a.heightmap.heights)).toEqual(Array.from(b.heightmap.heights));
    expect(a.features).toEqual(b.features);
  });

  it('gives different seeds different worlds', () => {
    expect(worldFingerprint(world('alpha'))).not.toBe(worldFingerprint(world('beta')));
  });

  it('matches the golden fingerprint (bump WORLDGEN_VERSION if generation changes)', () => {
    expect(worldFingerprint(world('golden'))).toMatchInlineSnapshot(`"14bd60a5"`);
  });

  it('lays out the five rings from the zone content', () => {
    const w = world('alpha');
    expect(w.zones.map((z) => z.id)).toEqual([
      'zone.campground-edge',
      'zone.whispering-pines',
      'zone.drowned-hollow',
      'zone.bone-orchard',
      'zone.hollowheart',
    ]);
    expect(w.radius).toBe(1200);
  });

  it('flattens a camp clearing at the centre and rises into a rim at the edge', () => {
    const w = world('alpha');
    const q = new TerrainQueries(w);
    for (let a = 0; a < 16; a++) {
      for (const r of [0, 10, 20, CAMP_CLEARING_RADIUS - 2]) {
        const x = r * Math.cos(a);
        const z = r * Math.sin(a);
        expect(Math.abs(q.heightAt(x, z))).toBeLessThan(0.05);
        expect(q.slopeAt(x, z)).toBeLessThan(0.05);
      }
      const edge = w.radius + 60;
      expect(q.heightAt(edge * Math.cos(a), edge * Math.sin(a))).toBeGreaterThan(RIM_HEIGHT * 0.6);
    }
  });

  it('builds static colliders from the heightmap and the deadfall logs', () => {
    const w = world('alpha');
    const c = worldColliders(w);
    const hf = c.heightfields[0]!;
    expect(hf.heights).toBe(w.heightmap.heights);
    expect(hf.heights.length).toBe((hf.rows + 1) * (hf.cols + 1));
    expect(hf.cols * hf.cellSize).toBeGreaterThan(2 * w.radius);
    expect(c.primitives.length).toBe(w.logs.length);
    expect(w.logs.length).toBeGreaterThan(0);
    for (const p of c.primitives) {
      const { x, y, z, w: qw } = p.rotation;
      expect(x * x + y * y + z * z + qw * qw).toBeCloseTo(1, 12);
    }
  });
});

describe('terrain features', () => {
  it('puts every feature type in every ring, with streams that have shallow and deep water', () => {
    for (const seed of ['alpha', 'beta', 'gamma']) {
      const w = world(seed);
      for (const zone of w.zones) {
        const here = w.features.filter((f) => f.ring === zone.ring);
        for (const type of FEATURE_TYPES) {
          expect(
            here.some((f) => f.type === type),
            `${seed} ring ${zone.ring} ${type}`,
          ).toBe(true);
        }
        const belt = here.find((f) => f.type === 'STREAM' && f.role === 'BELT')!;
        const sections = waterSections(belt);
        expect(sections.filter((s) => !s.deep).length).toBeGreaterThanOrEqual(2);
        expect(sections.some((s) => s.deep)).toBe(true);
      }
    }
  });

  it('makes rivers in Drowned Hollow and ravines further out', () => {
    const w = world('alpha');
    expect(w.features.some((f) => f.ring === 3 && f.kind === 'RIVER')).toBe(true);
    expect(w.features.some((f) => f.ring >= 4 && f.kind === 'RAVINE')).toBe(true);
  });

  it('gives watercourses a flow direction, downhill along the water surface', () => {
    const w = world('alpha');
    for (const f of w.features.filter((x) => x.type === 'STREAM')) {
      const n = f.points.length;
      const segs = f.closed ? n : n - 1;
      expect(f.flow).toHaveLength(segs);
      for (let s = 0; s < segs; s++) {
        const speed = f.flow![s]!;
        expect(Math.abs(speed)).toBeGreaterThan(0);
        const a = f.points[s]!;
        const b = f.points[(s + 1) % n]!;
        const [from, to] = speed > 0 ? [a, b] : [b, a];
        // Water never flows uphill (the drop into a closed loop's sink may be a waterfall).
        expect(to.level).toBeLessThanOrEqual(from.level + 1e-9);
      }
    }
  });

  it('keeps scattered features of one type apart (anti-repetition)', () => {
    for (const seed of ['alpha', 'beta']) {
      const scattered = world(seed).features.filter((f) => f.role === 'SCATTER');
      for (const a of scattered) {
        for (const b of scattered) {
          if (a.id >= b.id || a.type !== b.type || a.ring !== b.ring) continue;
          const d = Math.hypot(a.points[0]!.x - b.points[0]!.x, a.points[0]!.z - b.points[0]!.z);
          expect(d).toBeGreaterThanOrEqual(70);
        }
      }
    }
  });
});

describe('TerrainQueries', () => {
  const w = world('alpha');
  const q = new TerrainQueries(w);

  it('answers zoneAt with the ring at that distance from camp', () => {
    expect(q.zoneAt(0, 0).id).toBe('zone.campground-edge');
    expect(q.zoneAt(100, 0).ring).toBe(1);
    expect(q.zoneAt(0, -340).id).toBe('zone.whispering-pines');
    expect(q.zoneAt(585, 0).id).toBe('zone.drowned-hollow');
    expect(q.zoneAt(-600, -600).id).toBe('zone.bone-orchard');
    expect(q.zoneAt(0, 1100).id).toBe('zone.hollowheart');
    expect(q.zoneAt(5000, 0).id).toBe('zone.hollowheart');
    // Boundaries wobble by at most BOUNDARY_WOBBLE.
    expect(q.ringAt(205, 0)).toBe(1);
    expect(q.ringAt(235, 0)).toBe(2);
  });

  it('reports water depth and flow in streams, and nothing on dry ground', () => {
    const belt = w.features.find((f) => f.type === 'STREAM' && f.role === 'BELT' && f.ring === 2)!;
    let wet = 0;
    let flowing = 0;
    let deep = 0;
    for (const p of centreLine(belt)) {
      const water = q.waterAt(p.x, p.z);
      if (!water) continue;
      wet++;
      expect(water.depth).toBeCloseTo(q.waterDepthAt(p.x, p.z), 9);
      expect(water.surface).toBeGreaterThan(q.heightAt(p.x, p.z));
      const flow = q.flowAt(p.x, p.z);
      if (Math.hypot(flow.x, flow.z) > 0.1) flowing++;
      if (water.deep) {
        deep++;
        expect(water.depth).toBeGreaterThan(DEEP_WATER_DEPTH);
      }
    }
    expect(wet / belt.points.length).toBeGreaterThan(0.9);
    expect(flowing).toBeGreaterThan(belt.points.length * 0.5);
    expect(deep).toBeGreaterThan(0);
    expect(q.waterDepthAt(0, 0)).toBe(0);
    expect(q.flowAt(0, 0)).toEqual({ x: 0, z: 0 });
  });

  it('finds gully floors and walls', () => {
    const gully = w.features.find((f) => f.type === 'GULLY')!;
    const p = gully.points[Math.floor(gully.points.length / 2)]!;
    const g = q.gullyAt(p.x, p.z)!;
    expect(g).not.toBeNull();
    expect(g.onFloor).toBe(true);
    expect(g.depth).toBeGreaterThan(0);
    expect(['GULLY', 'RAVINE']).toContain(g.kind);
    expect(q.gullyAt(0, 0)).toBeNull();
    expect(q.featuresAt(p.x, p.z)).toContain('GULLY');
    expect(q.featuresAt(0, 0)).toEqual([]);
  });

  it('reports steeper slopes on ridges than in the clearing', () => {
    const ridges = w.features.filter((f) => f.type === 'RIDGE');
    const steepest = Math.max(
      ...ridges.flatMap((r) =>
        r.points.map((p) => {
          const off = (p.halfWidth + p.core) / 2;
          return q.slopeAt(p.x + off, p.z);
        }),
      ),
    );
    expect(steepest).toBeGreaterThan(0.3);
  });
});
