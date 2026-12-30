import { GroundCoverType, PoiType, ZoneType, loadGameContent, worldContent } from '@fch/content';
import { describe, expect, it } from 'vitest';
import {
  CARPET_CELL,
  createCarpet,
  LANE_COVER_SIZE,
  LANE_HALF_WIDTH,
  TRAIL_HALF_WIDTH,
  TerrainQueries,
  generateWorld,
  sampleTrail,
  sightLanes,
  type WorldData,
} from '../src';

const registry = loadGameContent();
const content = worldContent(registry);
const poiById = new Map(registry.all(PoiType).map((p) => [p.id as string, p]));
const SEEDS = ['test-scene', ...Array.from({ length: 19 }, (_, i) => `trailside-${i + 1}`)];

/** Sites only (no trees), with the finds asked for: what the trailside finds are placed against. */
const sitesOnly = new Map<string, WorldData>();
function sites(seed: string): WorldData {
  let w = sitesOnly.get(seed);
  if (!w) {
    w = generateWorld({ seed, ...content, vegetation: false, trailsideFinds: true });
    sitesOnly.set(seed, w);
  }
  return w;
}

/** Distance from (x, z) to the segment a–b. */
function toSegment(x: number, z: number, a: { x: number; z: number }, b: { x: number; z: number }) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
  return Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] as number;
}

describe('something to walk towards along every trail (#442)', () => {
  it('over 20 seeds, along every trail in rings 1 and 2, the nearest destination is 25 m away (median) and 45 m (worst) at most', () => {
    const near: number[] = [];
    for (const seed of SEEDS) {
      const w = sites(seed);
      const destinations = [...w.pois, ...w.landmarks];
      const outer = w.zones[1]!.outerRadius;
      for (const trail of w.trails) {
        for (const p of sampleTrail(trail)) {
          const r = Math.hypot(p.x, p.z);
          if (r < w.campClearingRadius || r > outer || Math.round(p.s) % 5 !== 0) continue;
          let best = Infinity;
          for (const d of destinations) {
            best = Math.min(best, Math.max(0, Math.hypot(d.x - p.x, d.z - p.z) - d.radius));
          }
          near.push(best);
        }
      }
    }
    expect(near.length).toBeGreaterThan(1000);
    expect(median(near)).toBeLessThanOrEqual(25);
    expect(Math.max(...near)).toBeLessThanOrEqual(45);
  }, 120_000);

  it('places only trailside kinds beside the trails, off the path, in their own zones and spacing', () => {
    let finds = 0;
    for (const seed of SEEDS.slice(0, 6)) {
      const w = sites(seed);
      const q = new TerrainQueries(w);
      const trailside = w.pois.filter((p) => p.trailside);
      finds += trailside.length;
      for (const site of w.pois) {
        const def = poiById.get(site.poi)!;
        // Content decides: a site is a find exactly when its kind is placed beside trails.
        expect(site.trailside === true, `${seed} ${site.poi}`).toBe(def.placement === 'TRAILSIDE');
      }
      w.pois.forEach((site, i) => expect(site.id).toBe(i));
      for (const site of trailside) {
        const def = poiById.get(site.poi)!;
        expect(def.zones).toContain(w.zones[site.ring - 1]!.id);
        // Off the trail's clear width, but only a few steps from it.
        const d = q.trailDistance(site.x, site.z);
        expect(d).toBeGreaterThanOrEqual(TRAIL_HALF_WIDTH + site.radius);
        expect(d).toBeLessThanOrEqual(TRAIL_HALF_WIDTH + site.radius + 4);
        expect(q.waterAt(site.x, site.z)).toBeNull();
        for (const p of site.parts) {
          expect(Math.hypot(p.x - site.x, p.z - site.z)).toBeLessThanOrEqual(site.radius);
          expect(q.trailDistance(p.x, p.z)).toBeGreaterThan(TRAIL_HALF_WIDTH);
        }
        for (const other of w.pois) {
          if (other !== site && other.poi === site.poi) {
            expect(Math.hypot(other.x - site.x, other.z - site.z)).toBeGreaterThanOrEqual(
              def.minSpacing,
            );
          }
          if (other !== site) {
            expect(Math.hypot(other.x - site.x, other.z - site.z)).toBeGreaterThan(
              other.radius + site.radius,
            );
          }
        }
      }
      // Every blocker (big rocks and the solid parts of sites) stays off every trail.
      for (const b of w.blockers) {
        expect(q.trailDistance(b.x, b.z)).toBeGreaterThan(TRAIL_HALF_WIDTH + b.radius - 1e-6);
      }
    }
    expect(finds).toBeGreaterThan(6 * 40);
  }, 120_000);

  it('places no finds when no kind is placed beside trails, and changes nothing else', () => {
    const w = sites('test-scene');
    const without = generateWorld({
      seed: 'test-scene',
      ...content,
      pois: content.pois.filter((p) => p.placement !== 'TRAILSIDE'),
      vegetation: false,
      trailsideFinds: true,
    });
    expect(without.pois.some((p) => p.trailside)).toBe(false);
    expect(without.pois).toEqual(w.pois.filter((p) => !p.trailside));
    expect(without.landmarks).toEqual(w.landmarks);
    expect(without.trails).toEqual(w.trails);
  }, 60_000);

  it('places no finds unless the world asks for them, and changes nothing else (supervisor, #449)', () => {
    const w = sites('test-scene');
    const plain = generateWorld({ seed: 'test-scene', ...content, vegetation: false });
    expect(w.pois.some((p) => p.trailside)).toBe(true);
    expect(plain.pois.some((p) => p.trailside)).toBe(false);
    expect(plain.pois).toEqual(w.pois.filter((p) => !p.trailside));
    expect(plain.landmarks).toEqual(w.landmarks);
    expect(plain.trails).toEqual(w.trails);
    expect(plain.blockers).toEqual(
      w.blockers.filter(
        (b) => !w.pois.some((p) => p.trailside && Math.hypot(p.x - b.x, p.z - b.z) <= p.radius),
      ),
    );
  }, 60_000);

  it('keeps a clear lane from the trail to every site near it: no trunk, big rock or big shrub', () => {
    for (const [seed, trailsideFinds] of [
      ['test-scene', true],
      ['trailside-1', true],
      ['test-scene', false],
    ] as const) {
      const w = generateWorld({ seed, ...content, trailsideFinds });
      const footprints = [...w.landmarks, ...w.pois];
      const lanes = sightLanes(w.trails, footprints);
      // Every find has its lane; so do most of the other sites.
      expect(lanes.length).toBeGreaterThanOrEqual(w.pois.filter((p) => p.trailside).length);
      const near = (x: number, z: number, pad: number) =>
        lanes.some((l) => toSegment(x, z, l[0]!, l[1]!) < LANE_HALF_WIDTH + pad - 1e-3);
      const t = w.trees;
      for (let i = 0; i < t.x.length; i++) {
        expect(near(t.x[i]!, t.z[i]!, t.radius[i]!), `${seed} tree ${i}`).toBe(false);
      }
      const inSite = (x: number, z: number) =>
        footprints.some((s) => Math.hypot(s.x - x, s.z - z) <= s.radius + 0.5);
      for (const b of w.blockers) {
        if (inSite(b.x, b.z)) continue; // a site's own solid parts
        expect(near(b.x, b.z, b.radius), `${seed} blocker at ${b.x},${b.z}`).toBe(false);
      }
      const c = w.cover;
      for (let i = 0; i < c.x.length; i++) {
        if (c.size[i]! <= LANE_COVER_SIZE) continue;
        expect(near(c.x[i]!, c.z[i]!, c.size[i]! / 2), `${seed} cover ${i}`).toBe(false);
      }
    }
  }, 120_000);

  it('keeps the ferns off a find, so what it is reads from the path', () => {
    const w = sites('test-scene');
    const carpet = createCarpet(
      new TerrainQueries(w),
      registry.all(ZoneType),
      registry.all(GroundCoverType),
    );
    const finds = w.pois.filter((p) => p.trailside);
    const cells = new Map<string, ReturnType<typeof carpet.cell>>();
    const plantsIn = (f: (typeof finds)[number], from: number, to: number) => {
      let n = 0;
      const [x0, x1] = [Math.floor((f.x - to) / CARPET_CELL), Math.floor((f.x + to) / CARPET_CELL)];
      const [z0, z1] = [Math.floor((f.z - to) / CARPET_CELL), Math.floor((f.z + to) / CARPET_CELL)];
      for (let cx = x0; cx <= x1; cx++)
        for (let cz = z0; cz <= z1; cz++) {
          const key = `${cx},${cz}`;
          let c = cells.get(key);
          if (!c) cells.set(key, (c = carpet.cell(cx, cz)));
          for (let i = 0; i < c.x.length; i++) {
            const d = Math.hypot(c.x[i]! - f.x, c.z[i]! - f.z);
            if (d >= from && d < to) n++;
          }
        }
      return n / (Math.PI * (to * to - from * from));
    };
    // Plants a square metre over the finds' footprints, and in a ring of forest round them.
    let [on, round] = [0, 0];
    for (const f of finds) {
      on += plantsIn(f, 0, f.radius);
      round += plantsIn(f, f.radius + 3, f.radius + 6);
    }
    expect(finds.length).toBeGreaterThan(60);
    expect(round).toBeGreaterThan(0);
    expect(on / round).toBeLessThan(0.3);
  });
});
