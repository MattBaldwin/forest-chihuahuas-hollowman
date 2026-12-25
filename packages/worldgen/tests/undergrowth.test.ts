import { GroundCoverType, ZoneType, loadGameContent, worldContent } from '@fch/content';
import { describe, expect, it } from 'vitest';
import {
  CARPET_CELL,
  createCarpet,
  generateWorld,
  TerrainQueries,
  CAMP_THICKET_REACH,
  THICKET_GAP,
  THICKET_TRAIL_REACH,
  worldFingerprint,
} from '../src';

/** #259: the dark places (thickets) and the carpet of small undergrowth. */
const registry = loadGameContent();
const content = worldContent(registry);
const zones = registry.all(ZoneType);
const cover = registry.all(GroundCoverType);
const SEEDS = ['test-scene', 'undergrowth-a', 'undergrowth-b'];
const worlds = SEEDS.map((seed) => generateWorld({ seed, ...content }));

const byCamp = (w: (typeof worlds)[number], t: { x: number; z: number; radius: number }) =>
  Math.hypot(t.x, t.z) - t.radius <= w.campClearingRadius + CAMP_THICKET_REACH + 5;

describe('thickets', () => {
  it('gives every ring that asks for them at least one, beside a trail', () => {
    for (const w of worlds) {
      const q = new TerrainQueries(w);
      for (const z of zones.filter((d) => d.vegetation?.thickets)) {
        const mine = w.thickets.filter((t) => t.ring === z.ring);
        expect(mine.length, `${w.seed} ${z.id}`).toBeGreaterThan(0);
        for (const t of mine) {
          const [lo, hi] = z.vegetation!.thickets!.radius;
          expect(t.radius).toBeGreaterThanOrEqual(lo);
          expect(t.radius).toBeLessThanOrEqual(hi);
          const trail = q.trailDistance(t.x, t.z);
          // Beside a trail, or at the edge of the camp clearing.
          if (!byCamp(w, t))
            expect(trail).toBeLessThanOrEqual(t.radius + THICKET_TRAIL_REACH + 0.5);
          // Never centred on the trail: there is always a way past.
          expect(trail).toBeGreaterThan(t.radius * 0.5);
        }
      }
    }
  });

  it('stands dark places round the camp, so the dread shows from the fire', () => {
    for (const w of worlds)
      expect(w.thickets.filter((t) => byCamp(w, t)).length, w.seed).toBeGreaterThanOrEqual(3);
  });

  it('keeps them apart, off the camp, and thick with trees', () => {
    for (const w of worlds) {
      w.thickets.forEach((t, i) => {
        expect(Math.hypot(t.x, t.z) - t.radius).toBeGreaterThan(w.campClearingRadius);
        for (const o of w.thickets.slice(i + 1))
          expect(Math.hypot(t.x - o.x, t.z - o.z)).toBeGreaterThanOrEqual(
            t.radius + o.radius + THICKET_GAP - 1e-6,
          );
      });
      const density = (x: number, z: number, r: number) => {
        let n = 0;
        for (let i = 0; i < w.trees.x.length; i++)
          if (Math.hypot(w.trees.x[i]! - x, w.trees.z[i]! - z) < r) n++;
        return n / (Math.PI * r * r);
      };
      const first = w.thickets.filter((t) => t.ring === 1);
      const inside = first.reduce((a, t) => a + density(t.x, t.z, t.radius), 0) / first.length;
      expect(inside).toBeGreaterThan(density(0, 0, 220) * 2);
    }
  });
});

describe('carpet', () => {
  const w = worlds[0]!;
  const q = new TerrainQueries(w);
  const carpet = createCarpet(q, zones, cover);

  it('grows a cell the same way in any order, without touching the world', () => {
    const before = worldFingerprint(w);
    const a = carpet.cell(3, 4);
    carpet.cell(-7, 2);
    const other = createCarpet(new TerrainQueries(w), zones, cover);
    other.cell(9, 9);
    expect(other.cell(3, 4)).toEqual(a);
    expect(worldFingerprint(w)).toBe(before);
  });

  it('covers the lush ring, stays in its cell, and leaves trails and the campfire bare', () => {
    let plants = 0;
    for (let cx = -8; cx < 8; cx++)
      for (let cz = -8; cz < 8; cz++) {
        const c = carpet.cell(cx, cz);
        plants += c.x.length;
        for (let i = 0; i < c.x.length; i++) {
          const x = c.x[i]!;
          const z = c.z[i]!;
          expect(Math.floor(x / CARPET_CELL)).toBe(cx);
          expect(Math.floor(z / CARPET_CELL)).toBe(cz);
          expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(w.campClearingRadius * 0.2);
          expect(q.trailDistance(x, z)).toBeGreaterThanOrEqual(1.1);
          expect(q.waterAt(x, z)).toBeNull();
        }
      }
    expect(plants).toBeGreaterThan(5000);
  });

  it('grows nothing living where the forest is dead', () => {
    const alive = new Set(cover.filter((c) => c.alive).map((c) => String(c.id)));
    let plants = 0;
    for (let cx = -70; cx < -60; cx++)
      for (let cz = -25; cz < -15; cz++) {
        const c = carpet.cell(cx, cz);
        plants += c.kind.length;
        for (const k of c.kind) expect(alive.has(carpet.kinds[k]!)).toBe(false);
      }
    expect(plants).toBeGreaterThan(0);
  });
});
