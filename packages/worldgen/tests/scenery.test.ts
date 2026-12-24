import {
  PoiType,
  TreeSpeciesType,
  ZoneType,
  loadGameContent,
  worldContent,
  type ZoneDef,
} from '@fch/content';
import { describe, expect, it } from 'vitest';
import {
  CLEARING_MARGIN,
  DEEP_WATER_DEPTH,
  POI_VARIETY,
  TRAIL_COUNT,
  TRAIL_MARGIN,
  TRUNK_COLLIDER_HEIGHT,
  TerrainQueries,
  campPropCollider,
  generateWorld,
  poiRoutes,
  poiVariety,
  sceneryFingerprint,
  spacingFor,
  poissonDisc,
  worldColliders,
  worldFingerprint,
  type WorldData,
  type WorldPrimitive,
} from '../src';
import { createRng } from '@fch/shared';

const registry = loadGameContent();
const content = worldContent(registry);
const zoneById = new Map(registry.all(ZoneType).map((z) => [z.id as string, z]));
const poiById = new Map(registry.all(PoiType).map((p) => [p.id as string, p]));

const cache = new Map<string, WorldData>();
function world(seed: string): WorldData {
  let w = cache.get(seed);
  if (!w) {
    w = generateWorld({ seed, ...content });
    cache.set(seed, w);
  }
  return w;
}

/** Horizontal distance from (x, z) to a static collider's footprint edge (≤ 0 = inside). */
function clearance(p: WorldPrimitive, x: number, z: number): number {
  if (p.shape.type === 'CYLINDER') {
    return Math.hypot(p.position.x - x, p.position.z - z) - p.shape.radius;
  }
  // A log capsule lying along (cos yaw, 0, sin yaw), recovered from its rotation.
  const { x: qx, z: qz } = p.rotation;
  const len = Math.hypot(qx, qz) || 1;
  const dx = -qz / len;
  const dz = qx / len;
  const half = p.shape.halfHeight;
  const t = Math.max(-half, Math.min(half, (x - p.position.x) * dx + (z - p.position.z) * dz));
  return Math.hypot(x - (p.position.x + dx * t), z - (p.position.z + dz * t)) - p.shape.radius;
}

describe('scenery placement', () => {
  it('is deterministic per seed and independent of content order', () => {
    const a = world('scenery-a');
    const b = generateWorld({
      seed: 'scenery-a',
      zones: [...content.zones].reverse(),
      treeSpecies: [...content.treeSpecies].reverse(),
      groundCover: [...content.groundCover].reverse(),
      pois: [...content.pois].reverse(),
      poiParts: [...content.poiParts].reverse(),
      landmarks: [...content.landmarks].reverse(),
    });
    expect(sceneryFingerprint(b)).toBe(sceneryFingerprint(a));
    expect(worldFingerprint(b)).toBe(worldFingerprint(a));
    expect(b.pois).toEqual(a.pois);
    expect(sceneryFingerprint(world('scenery-b'))).not.toBe(sceneryFingerprint(a));
  }, 60_000);

  it('scatters trees at each zone’s density, with every species of its mix', () => {
    for (const seed of ['scenery-a', 'scenery-b']) {
      const w = world(seed);
      const q = new TerrainQueries(w);
      const perRing = new Map<number, Map<string, number>>();
      const t = w.trees;
      for (let i = 0; i < t.x.length; i++) {
        const ring = q.ringAt(t.x[i]!, t.z[i]!);
        const m = perRing.get(ring) ?? new Map<string, number>();
        const id = t.species[t.speciesIndex[i]!]!;
        m.set(id, (m.get(id) ?? 0) + 1);
        perRing.set(ring, m);
      }
      for (const layout of w.zones) {
        const zone = zoneById.get(layout.id) as ZoneDef;
        const m = perRing.get(layout.ring)!;
        const count = [...m.values()].reduce((a, b) => a + b, 0);
        const area = Math.PI * (layout.outerRadius ** 2 - layout.innerRadius ** 2) * 1e-4;
        // Water, trails, sites and the clearing take some ground; the rest is at density.
        const perHa = count / area;
        expect(perHa, `${seed} ${layout.id}`).toBeGreaterThan(zone.vegetation!.treeDensity * 0.7);
        expect(perHa, `${seed} ${layout.id}`).toBeLessThan(zone.vegetation!.treeDensity * 1.2);
        for (const { species } of zone.vegetation!.trees) {
          expect(m.get(species) ?? 0, `${seed} ${layout.id} ${species}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('grows a mixed forest: conifers, hardwoods and snags in every ring; the Pines lean conifer', () => {
    const w = world('scenery-a');
    const q = new TerrainQueries(w);
    const kinds = new Map<number, Record<string, number>>();
    const t = w.trees;
    for (let i = 0; i < t.x.length; i++) {
      const ring = q.ringAt(t.x[i]!, t.z[i]!);
      const k = kinds.get(ring) ?? { CONIFER: 0, HARDWOOD: 0, SNAG: 0 };
      k[t.kinds[t.speciesIndex[i]!]!]! += 1;
      kinds.set(ring, k);
    }
    for (const [ring, k] of kinds) {
      const total = k.CONIFER! + k.HARDWOOD! + k.SNAG!;
      expect(k.CONIFER! / total, `ring ${ring} conifers`).toBeGreaterThan(0.1);
      expect(k.HARDWOOD! / total, `ring ${ring} hardwoods`).toBeGreaterThan(0.1);
      expect(k.SNAG!, `ring ${ring} snags`).toBeGreaterThan(0);
    }
    const pines = kinds.get(2)!;
    expect(pines.CONIFER!).toBeGreaterThan(pines.HARDWOOD! + pines.SNAG!);
  });

  it('keeps trees and rocks out of deep water, the camp clearing, trails and sites', () => {
    const w = world('scenery-a');
    const q = new TerrainQueries(w);
    const t = w.trees;
    for (let i = 0; i < t.x.length; i++) {
      const x = t.x[i]!;
      const z = t.z[i]!;
      expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(w.campClearingRadius + CLEARING_MARGIN);
      expect(q.waterAt(x, z)?.deep ?? false).toBe(false);
      expect(q.trailDistance(x, z)).toBeGreaterThan(1.5 + t.radius[i]!);
      expect(q.siteAt(x, z)).toBeNull();
      // Standing on the ground, never floating.
      expect(t.y[i]!).toBeLessThanOrEqual(q.heightAt(x, z) + 1e-3);
    }
  }, 60_000);

  it('gives every tree a trunk collider, and keeps the camp clearing and trails collision-free', () => {
    const w = world('scenery-a');
    const { primitives } = worldColliders(w);
    const scenery = w.logs.length + w.trees.x.length + w.blockers.length;
    // The camp's props (#280) come last, one each, and are the only colliders in the clearing.
    expect(w.campProps.length).toBeGreaterThan(0);
    expect(primitives.length).toBe(scenery + w.campProps.length);
    const camp = new Set(primitives.slice(scenery));
    expect([...camp]).toEqual(w.campProps.map(campPropCollider));
    const trunk = primitives[w.logs.length]!;
    expect(trunk.shape).toEqual({
      type: 'CYLINDER',
      halfHeight: (w.trees.height[0]! * TRUNK_COLLIDER_HEIGHT) / 2,
      radius: w.trees.radius[0]!,
    });
    expect(trunk.position.x).toBe(w.trees.x[0]);

    const near = (x: number, z: number, r: number) =>
      primitives.filter((p) => Math.hypot(p.position.x - x, p.position.z - z) < r + 12);
    for (const p of near(0, 0, w.campClearingRadius)) {
      if (camp.has(p)) continue;
      expect(clearance(p, 0, 0)).toBeGreaterThan(w.campClearingRadius);
    }
    expect(w.trails).toHaveLength(TRAIL_COUNT);
    for (const trail of w.trails) {
      for (let i = 0; i + 1 < trail.points.length; i++) {
        const a = trail.points[i]!;
        const b = trail.points[i + 1]!;
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const around = near((a.x + b.x) / 2, (a.z + b.z) / 2, len / 2 + 4);
        for (let s = 0; s <= len; s += 1) {
          const x = a.x + ((b.x - a.x) * s) / len;
          const z = a.z + ((b.z - a.z) * s) / len;
          for (const p of around) {
            expect(
              clearance(p, x, z),
              `trail ${trail.id} at ${x.toFixed(1)},${z.toFixed(1)}`,
            ).toBeGreaterThan(trail.halfWidth + TRAIL_MARGIN - 1e-6);
          }
        }
      }
    }
  }, 60_000);

  it('runs trails from the camp clearing out through every ring, fording belts where shallow', () => {
    for (const seed of ['scenery-a', 'scenery-b']) {
      const w = world(seed);
      const q = new TerrainQueries(w);
      for (const trail of w.trails) {
        const first = trail.points[0]!;
        expect(Math.hypot(first.x, first.z)).toBeLessThan(w.campClearingRadius);
        const rings = new Set(trail.points.map((p) => q.ringAt(p.x, p.z)));
        expect([...rings].sort()).toEqual(w.zones.map((z) => z.ring));
        for (const p of trail.points) {
          expect(q.waterDepthAt(p.x, p.z), `${seed} trail ${trail.id}`).toBeLessThanOrEqual(
            DEEP_WATER_DEPTH,
          );
        }
      }
    }
  });

  it('places every landmark in an eligible ring and band, clear of trails', () => {
    for (const seed of ['scenery-a', 'scenery-b', 'scenery-c']) {
      const w = world(seed);
      const q = new TerrainQueries(w);
      const expected = content.landmarks.flatMap((l) =>
        Array.from({ length: l.count }, () => l.id),
      );
      expect(w.landmarks.map((l) => l.landmark).sort()).toEqual([...expected].sort());
      for (const site of w.landmarks) {
        const def = content.landmarks.find((l) => l.id === site.landmark)!;
        const zone = w.zones[site.ring - 1]!;
        expect(def.zones).toContain(zone.id);
        const t =
          (Math.hypot(site.x, site.z) - zone.innerRadius) / (zone.outerRadius - zone.innerRadius);
        expect(t).toBeGreaterThanOrEqual(def.band[0] - 1e-9);
        expect(t).toBeLessThanOrEqual(def.band[1] + 1e-9);
        expect(q.trailDistance(site.x, site.z)).toBeGreaterThan(site.radius);
      }
    }
  }, 60_000);

  it('assembles points of interest from parts, spaced by type, with hollowed campsites in every ring', () => {
    for (const seed of ['scenery-a', 'scenery-b', 'scenery-c']) {
      const w = world(seed);
      for (const site of w.pois) {
        const def = poiById.get(site.poi)!;
        expect(def.zones).toContain(w.zones[site.ring - 1]!.id);
        // Parts come from the site's group and respect each slot's count.
        for (const { slot, count } of def.parts.slots) {
          const n = site.parts.filter((p) => p.slot === slot).length;
          expect(n).toBeLessThanOrEqual(count[1]);
        }
        for (const p of site.parts) {
          const part = content.poiParts.find((x) => x.id === p.part)!;
          expect(part.groups).toContain(def.parts.group);
          expect(Math.hypot(p.x - site.x, p.z - site.z)).toBeLessThanOrEqual(site.radius);
        }
        for (const other of w.pois) {
          if (other !== site && other.poi === site.poi) {
            expect(Math.hypot(other.x - site.x, other.z - site.z)).toBeGreaterThanOrEqual(
              def.minSpacing,
            );
          }
        }
      }
      for (const zone of w.zones) {
        const camps = w.pois.filter(
          (p) => p.ring === zone.ring && p.poi === 'poi.hollowed-campsite',
        );
        expect(camps.length, `${seed} ring ${zone.ring}`).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('builds every hollowed campsite from a shelter, an occupant, a journal, loot and scare hooks, never repeating one', () => {
    for (const seed of ['scenery-a', 'scenery-b', 'scenery-c']) {
      const camps = world(seed).pois.filter((p) => p.poi === 'poi.hollowed-campsite');
      expect(new Set(camps.map((c) => c.variant)).size).toBe(camps.length);
      for (const c of camps) {
        const slots = new Set(c.parts.map((p) => p.slot));
        for (const s of ['SHELTER', 'BELONGINGS', 'OCCUPANT', 'LORE', 'LOOT', 'SCARE']) {
          expect(slots.has(s as never), `${c.variant} ${s}`).toBe(true);
        }
        expect(c.hooks.length).toBeGreaterThan(0);
        expect(c.parts.some((p) => p.loot > 0)).toBe(true);
      }
    }
  });

  it('answers perch queries from tree species data, in the branches', () => {
    const w = world('scenery-a');
    const q = new TerrainQueries(w);
    const trees = q.treesNear(200, 120, 25);
    expect(trees.length).toBeGreaterThan(0);
    const perches = q.perchesNear(200, 120, 25);
    expect(perches.length).toBeGreaterThanOrEqual(trees.length);
    const species = new Map(registry.all(TreeSpeciesType).map((s) => [s.id as string, s]));
    for (const p of perches) {
      const t = w.trees;
      const h = t.height[p.tree]!;
      const def = species.get(p.species)!;
      expect(p.y - t.y[p.tree]!).toBeCloseTo(def.perches[p.perch]!.at[1] * h, 4);
      expect(Math.hypot(p.x - t.x[p.tree]!, p.z - t.z[p.tree]!)).toBeLessThanOrEqual(
        def.crown.width * 1.25 * h + 1e-6,
      );
      expect(p.y).toBeGreaterThan(q.heightAt(p.x, p.z) + 2);
    }
    const crows = q.perchesNear(200, 120, 25, 'crow');
    expect(crows.every((p) => p.tags.includes('crow'))).toBe(true);
    expect(crows.length).toBeLessThanOrEqual(perches.length);
  });
});

describe('Poisson-disc sampling', () => {
  it('keeps samples apart and packs them to the calibrated density', () => {
    const spacing = spacingFor(60);
    const pts = poissonDisc(createRng('poisson'), 300, spacing, spacing, () => spacing);
    let closest = Infinity;
    for (let i = 0; i < pts.x.length; i += 7) {
      for (let j = 0; j < pts.x.length; j++) {
        if (i !== j)
          closest = Math.min(closest, Math.hypot(pts.x[i]! - pts.x[j]!, pts.z[i]! - pts.z[j]!));
      }
    }
    expect(closest).toBeGreaterThanOrEqual(spacing - 1e-9);
    const perHa = pts.x.length / (Math.PI * 300 * 300 * 1e-4);
    expect(perHa).toBeGreaterThan(60 * 0.9);
    expect(perHa).toBeLessThan(60 * 1.1);
  });
});

describe('point of interest variety (50 seeds)', () => {
  it('never lets one kind dominate a ring, and no route out of camp meets a kind twice in a row', () => {
    const totals = new Map<number, Map<string, number>>();
    for (let s = 0; s < 50; s++) {
      const w = generateWorld({ seed: `variety-${s}`, ...content, vegetation: false });
      const v = poiVariety(w);
      expect(v.repeatedRoutes, `seed ${s}`).toBe(0);
      for (const [ring, m] of v.perRing) {
        const n = [...m.values()].reduce((a, b) => a + b, 0);
        if (n >= POI_VARIETY.minSitesForShare) {
          expect(v.topShare.get(ring)!, `seed ${s} ring ${ring}`).toBeLessThanOrEqual(
            POI_VARIETY.maxShareInRing,
          );
        }
        const t = totals.get(ring) ?? new Map<string, number>();
        for (const [k, c] of m) t.set(k, (t.get(k) ?? 0) + c);
        totals.set(ring, t);
      }
      expect(poiRoutes(w)[0]!.length).toBe(w.zones.length);
    }
    // The report: kinds per ring over all 50 worlds.
    const report = [...totals]
      .sort(([a], [b]) => a - b)
      .map(([ring, m]) => {
        const n = [...m.values()].reduce((a, b) => a + b, 0);
        const rows = [...m]
          .sort((a, b) => b[1] - a[1])
          .map(([k, c]) => `${k.replace('poi.', '')} ${((100 * c) / n).toFixed(0)}%`);
        return `ring ${ring} (${n}): ${rows.join(', ')}`;
      });
    console.log(`POI type distribution over 50 seeds\n${report.join('\n')}`);
    for (const [ring, m] of totals) {
      const n = [...m.values()].reduce((a, b) => a + b, 0);
      expect(Math.max(...m.values()) / n, `ring ${ring}`).toBeLessThanOrEqual(
        POI_VARIETY.maxShareOverSeeds,
      );
    }
  }, 120_000);
});
