import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import { ContentRegistry, formatIssue } from '../src/registry';
import GroundCoverType from '../src/types/ground-cover';
import LandmarkType from '../src/types/landmark';
import PoiType from '../src/types/poi';
import PoiPartType from '../src/types/poi-part';
import TreeSpeciesType, { checkTreeSpecies, type TreeSpeciesDef } from '../src/types/tree-species';
import ZoneType from '../src/types/zone';

const registry = loadGameContent();
const species = registry.all(TreeSpeciesType);
const zones = registry.all(ZoneType).sort((a, b) => a.ring - b.ring);
const kindOf = new Map(species.map((s) => [s.id as string, s.kind]));

describe('tree species (bible → Forest composition)', () => {
  it('has at least three conifers, three hardwoods and dead snags', () => {
    const count = (k: string) => species.filter((s) => s.kind === k).length;
    expect(count('CONIFER')).toBeGreaterThanOrEqual(3);
    expect(count('HARDWOOD')).toBeGreaterThanOrEqual(3);
    expect(count('SNAG')).toBeGreaterThanOrEqual(1);
  });

  it('is late summer: every living tree has green foliage, snags none, and every tree has perches', () => {
    for (const s of species) {
      if (s.kind === 'SNAG') expect(s.colors.foliage, s.id).toBeUndefined();
      else expect(s.colors.foliage, s.id).toBeDefined();
      if (s.kind === 'HARDWOOD') {
        expect(s.leafShape, s.id).toBeDefined();
        expect(s.leafRetention, s.id).toBeGreaterThan(0);
        expect(s.leafRetention, s.id).toBeLessThanOrEqual(0.35);
        expect(s.colors.leaves, s.id).toBeDefined();
      }
      expect(s.perches.length, s.id).toBeGreaterThan(0);
    }
  });

  it('gives conifers, hardwoods and snags different silhouettes', () => {
    const forms = (k: string) =>
      new Set(species.filter((s) => s.kind === k).map((s) => s.crown.form));
    const conifer = forms('CONIFER');
    const hardwood = forms('HARDWOOD');
    expect([...conifer].some((f) => hardwood.has(f))).toBe(false);
    expect(forms('SNAG')).toEqual(new Set(['BROKEN']));
    // Conifers have narrow crowns; hardwood crowns spread wider.
    const widest = (k: string) =>
      Math.max(...species.filter((s) => s.kind === k).map((s) => s.crown.width));
    expect(widest('HARDWOOD')).toBeGreaterThan(widest('CONIFER'));
  });

  it('rejects a forest without enough of each kind, or green leaves on a snag', () => {
    const oak = species.find((s) => s.kind === 'HARDWOOD') as TreeSpeciesDef;
    const v = checkTreeSpecies([
      { ...oak, leafRetention: 0.9, colors: { ...oak.colors, foliage: '#00ff00' } },
    ]);
    const snag = species.find((s) => s.kind === 'SNAG') as TreeSpeciesDef;
    const bare = { ...oak.colors, foliage: undefined };
    v.push(
      ...checkTreeSpecies([
        { ...snag, colors: { ...snag.colors, foliage: '#00ff00' } },
        { ...oak, colors: bare },
        { ...oak, leafShape: undefined },
      ]),
    );
    const messages = v.map((x) => x.message).join('\n');
    expect(messages).toMatch(/at least 3 CONIFER/);
    expect(messages).toMatch(/Snags are dead/);
    expect(messages).toMatch(/living trees have foliage/);
    expect(messages).toMatch(/only hardwoods, have a leaf shape/);
    expect(messages).toMatch(/at most 0.35/);
  });

  it('rejects a perch outside the crown', () => {
    const r = new ContentRegistry().addTypes([TreeSpeciesType]);
    r.register([
      {
        id: 'tree-species.bad',
        name: 'Bad',
        kind: 'CONIFER',
        height: [10, 12],
        trunkRadius: 0.3,
        crown: { form: 'SPIRE', base: 0.2, width: 0.2, limbs: 6 },
        colors: { bark: '#222222', foliage: '#112211' },
        perches: [{ at: [2, 0.5, 0] }],
      },
    ]);
    expect(r.validate().map(formatIssue).join('\n')).toMatch(/Perches must sit inside the crown/);
  });
});

describe('zone vegetation', () => {
  it('is lush at the camp and dead by the Bone Orchard, decaying outwards (#259)', () => {
    const alive = [...zones].sort((a, b) => a.ring - b.ring).map((z) => z.vegetation!.vitality);
    expect(alive[0]).toBe(1);
    expect(zones.find((z) => String(z.id) === 'zone.bone-orchard')!.vegetation!.vitality).toBe(0);
    for (let i = 1; i < alive.length; i++) expect(alive[i]).toBeLessThanOrEqual(alive[i - 1]!);
  });

  it('mixes conifers and hardwoods in every zone; Whispering Pines leans conifer', () => {
    for (const zone of zones) {
      const weight = (k: string) =>
        (zone.vegetation?.trees ?? [])
          .filter((t) => kindOf.get(t.species) === k)
          .reduce((a, t) => a + t.weight, 0);
      expect(weight('CONIFER'), zone.id).toBeGreaterThan(0);
      expect(weight('HARDWOOD'), zone.id).toBeGreaterThan(0);
      if (String(zone.id) === 'zone.whispering-pines') {
        expect(weight('CONIFER')).toBeGreaterThan(weight('HARDWOOD') + weight('SNAG'));
      }
    }
  });

  it('has thick leaf litter, rocks and undergrowth in every zone', () => {
    const cover = new Map(registry.all(GroundCoverType).map((c) => [c.id as string, c]));
    for (const zone of zones) {
      const v = zone.vegetation!;
      expect(v, zone.id).toBeDefined();
      expect(v.leafLitter, zone.id).toBeGreaterThanOrEqual(0.4);
      expect(v.rockDensity).toBeGreaterThan(0);
      expect(v.foliageDensity).toBeGreaterThan(0);
      const classes = new Set(v.groundCover.map((g) => cover.get(g.cover)?.class));
      expect(classes, zone.id).toEqual(new Set(['ROCK', 'FOLIAGE']));
    }
  });
});

describe('points of interest and landmarks', () => {
  const pois = registry.all(PoiType);
  const parts = registry.all(PoiPartType);

  it('puts hollowed campsites in every ring, never repeating a variant (bible #16)', () => {
    const camp = pois.find((p) => String(p.id) === 'poi.hollowed-campsite');
    expect(camp?.zones.length).toBe(zones.length);
    expect(camp?.minPerRing).toBeGreaterThanOrEqual(1);
    expect(camp?.uniqueVariants).toBe(true);
    expect(camp?.parts.slots.map((s) => s.slot).sort()).toEqual([
      'BELONGINGS',
      'LOOT',
      'LORE',
      'OCCUPANT',
      'SCARE',
      'SHELTER',
    ]);
  });

  it('has parts for every required slot of every kind, in every ring it appears in', () => {
    for (const poi of pois) {
      for (const zoneId of poi.zones) {
        const ring = zones.find((z) => z.id === zoneId)?.ring as number;
        for (const { slot, count } of poi.parts.slots) {
          const pool = parts.filter(
            (p) =>
              p.slot === slot &&
              p.groups.includes(poi.parts.group) &&
              (p.rings.length === 0 || p.rings.includes(ring)),
          );
          expect(pool.length, `${poi.id} ${slot} ring ${ring}`).toBeGreaterThanOrEqual(count[1]);
        }
      }
    }
  });

  it('gives everything beside a trail a part that reads from the path: 1.2 m tall, always (#450)', () => {
    /** How high the primitives reach above the ground, each turned as it is drawn (Euler XYZ). */
    const height = (p: (typeof parts)[number]) =>
      Math.max(
        ...p.placeholder.map(({ size: [w, h, d], at, rotation: [x, y, z] = [0, 0, 0] }) => {
          const across = Math.cos(x) * Math.sin(z) + Math.sin(x) * Math.sin(y) * Math.cos(z);
          const up = Math.cos(x) * Math.cos(z) - Math.sin(x) * Math.sin(y) * Math.sin(z);
          const deep = Math.sin(x) * Math.cos(y);
          return at[1] + (Math.abs(across) * w + Math.abs(up) * h + Math.abs(deep) * d) / 2;
        }),
      );
    const finds = pois.filter((p) => p.placement === 'TRAILSIDE');
    expect(finds.length).toBeGreaterThanOrEqual(3);
    for (const poi of finds) {
      const always = poi.parts.slots.filter(({ slot, count }) => {
        const pool = parts.filter((p) => p.slot === slot && p.groups.includes(poi.parts.group));
        return count[0] > 0 && pool.every((p) => height(p) >= 1.2);
      });
      expect(always.length, poi.id).toBeGreaterThan(0);
    }
  });

  it('offers enough kinds per ring for the anti-repetition rules', () => {
    for (const zone of zones) {
      const kinds = pois.filter((p) => p.zones.includes(zone.id));
      expect(kinds.length, zone.id).toBeGreaterThanOrEqual(5);
    }
  });

  it('places the Hollowman’s lair in Hollowheart', () => {
    const lair = registry.get(LandmarkType, 'landmark.hollowmans-lair');
    expect(lair?.zones).toEqual(['zone.hollowheart']);
    expect(lair?.count).toBe(1);
  });

  it('gives every lore part text, and every loot part loot rolls', () => {
    for (const p of parts) {
      if (p.slot === 'LORE') expect(p.text, p.id).toBeDefined();
      if (p.slot === 'LOOT') expect(p.lootRolls, p.id).toBeDefined();
    }
  });
});
