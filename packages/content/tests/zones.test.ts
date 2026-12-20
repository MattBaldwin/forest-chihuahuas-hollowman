import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import { ContentRegistry, formatIssue } from '../src/registry';
import EnemyTableType from '../src/types/enemy-table';
import ZoneType, { TERRAIN_FEATURE_TYPES, checkZones, type ZoneDef } from '../src/types/zone';

const zones = () =>
  loadGameContent()
    .all(ZoneType)
    .sort((a, b) => a.ring - b.ring);

describe('zone content', () => {
  it('defines the five rings of the bible, hardest and richest outermost', () => {
    const z = zones();
    expect(z.map((d) => [d.ring, d.name, d.difficulty, d.lootTier])).toEqual([
      [1, 'Campground Edge', 'EASY', 'NORMAL'],
      [2, 'Whispering Pines', 'MEDIUM', 'UNCOMMON'],
      [3, 'Drowned Hollow', 'HARD', 'RARE'],
      [4, 'The Bone Orchard', 'VERY_HARD', 'EPIC'],
      [5, 'Hollowheart', 'EXTREME', 'LEGENDARY'],
    ]);
  });

  it('gives each ring the chihuahua rarities of the bible', () => {
    const rarities = zones().map((d) =>
      Object.entries(d.chihuahuaRarityWeights)
        .filter(([, w]) => (w ?? 0) > 0)
        .map(([r]) => r),
    );
    expect(rarities).toEqual([
      ['NORMAL'],
      ['NORMAL', 'UNCOMMON'],
      ['UNCOMMON', 'RARE'],
      ['RARE', 'EPIC'],
      ['EPIC', 'LEGENDARY'],
    ]);
  });

  it('references enemy tables and ambience, and weights every feature type', () => {
    const registry = loadGameContent();
    for (const zone of zones()) {
      expect(zone.enemyTables.length).toBeGreaterThan(0);
      for (const id of zone.enemyTables) expect(registry.get(EnemyTableType, id)).toBeDefined();
      expect(zone.ambience.length).toBeGreaterThan(0);
      for (const type of TERRAIN_FEATURE_TYPES) {
        expect(zone.terrain.featureMix[type]).toBeGreaterThan(0);
      }
    }
  });
});

describe('zone rules', () => {
  const base = (): ZoneDef[] => zones().map((z) => structuredClone(z));

  it('accepts the shipped zones', () => {
    expect(checkZones(base())).toEqual([]);
  });

  it('rejects gaps, falling difficulty, dropping loot and a missing feature type', () => {
    const z = base();
    z[1]!.innerRadius += 10;
    z[2]!.difficulty = 'EASY';
    z[3]!.lootTier = 'NORMAL';
    z[4]!.terrain.featureMix.BOG = 0;
    const messages = checkZones(z).map((v) => `${v.id} ${v.path?.join('.')}`);
    expect(messages).toEqual(
      expect.arrayContaining([
        'zone.whispering-pines innerRadius',
        'zone.drowned-hollow difficulty',
        'zone.bone-orchard lootTier',
        'zone.hollowheart terrain.featureMix.BOG',
      ]),
    );
  });

  it('rejects chihuahua rarity that drops outwards (#149)', () => {
    const z = base().sort((a, b) => a.ring - b.ring);
    // Ring 4's commonest rarity below ring 3's (Uncommon).
    z[3]!.chihuahuaRarityWeights = { NORMAL: 1, EPIC: 2 };
    // Ring 5's rarest rarity below ring 4's.
    z[4]!.chihuahuaRarityWeights = { RARE: 1 };
    const messages = checkZones(z).map((v) => `${v.id} ${v.path?.join('.')}`);
    expect(messages).toEqual(
      expect.arrayContaining([
        'zone.bone-orchard chihuahuaRarityWeights',
        'zone.hollowheart chihuahuaRarityWeights',
      ]),
    );
    expect(messages).toHaveLength(2);
  });

  it('accepts overlapping rarity ranges and ignores rarities weighted zero', () => {
    const z = base().sort((a, b) => a.ring - b.ring);
    z[1]!.chihuahuaRarityWeights = { NORMAL: 1, UNCOMMON: 1, LEGENDARY: 0 };
    z[2]!.chihuahuaRarityWeights = { UNCOMMON: 1, RARE: 1 };
    expect(checkZones(z)).toEqual([]);
  });

  it('rejects fog that thins outwards', () => {
    const z = base().sort((a, b) => a.ring - b.ring);
    z[2]!.atmosphere.fogDensity = z[1]!.atmosphere.fogDensity / 2;
    const messages = checkZones(z).map((v) => `${v.id} ${v.path?.join('.')}`);
    expect(messages).toEqual(['zone.drowned-hollow atmosphere.fogDensity']);
  });

  it('gives every ring its own fog colour, densest and darkest at the heart', () => {
    const z = zones().sort((a, b) => a.ring - b.ring);
    expect(new Set(z.map((d) => d.atmosphere.fogColor)).size).toBe(z.length);
    const last = z[z.length - 1]!.atmosphere;
    for (const d of z.slice(0, -1)) {
      expect(last.fogDensity).toBeGreaterThan(d.atmosphere.fogDensity);
      expect(last.fogBrightness).toBeLessThan(d.atmosphere.fogBrightness);
      expect(last.moonlight).toBeLessThan(d.atmosphere.moonlight);
    }
  });

  it('rejects rings that are not numbered 1..N from the camp', () => {
    const z = base();
    z[0]!.innerRadius = 5;
    z[4]!.ring = 7;
    const paths = checkZones(z).map((v) => v.path?.join('.'));
    expect(paths).toContain('innerRadius');
    expect(paths).toContain('ring');
  });

  it('rejects shallow water deeper than deep water, and a zone with no enemy table', () => {
    const [zone] = base();
    const registry = new ContentRegistry().addTypes([ZoneType, EnemyTableType]);
    const bad = {
      ...zone,
      enemyTables: [],
      terrain: {
        ...zone!.terrain,
        water: { ...zone!.terrain.water, shallowDepth: [1, 2], deepDepth: [1.5, 3] },
      },
    };
    let issues: string[] = [];
    try {
      registry.register([bad]);
    } catch (error) {
      issues = (error as { issues: Parameters<typeof formatIssue>[0][] }).issues.map(formatIssue);
    }
    expect(issues.some((i) => i.includes('enemyTables'))).toBe(true);
    expect(issues.some((i) => i.includes('deepDepth'))).toBe(true);
  });
});
