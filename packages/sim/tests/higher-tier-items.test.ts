import { ItemType, loadGameContent } from '@fch/content';
import { createRng } from '@fch/shared';
import { describe, expect, it } from 'vitest';
import { DEFAULT_COMBAT } from '../src/combat/config';
import { strikeHeight, sweepStrike, type Hitbox } from '../src/combat/hits';
import { createWeaponLookup, effectiveStats, resolveAttack } from '../src/combat/weapons';
import { EnemyType } from '@fch/content';
import { aggregateStats, type StatItem } from '../src/equipment/stats';
import { createLootRoller } from '../src/loot/roll';
import { DEFAULT_CHARACTER } from '../src/physics/physics-world';

/**
 * #485: the chest's higher tiers. Each item changes one way of playing, through the effects the
 * sim applies today (no light stats, no health restore): the numbers here are what a player gets.
 */
describe('higher-tier items (#485)', () => {
  const content = loadGameContent();
  const lookup = (id: string): StatItem | undefined => content.get(ItemType, id);
  const wearing = (slots: Record<string, string>) =>
    effectiveStats(
      aggregateStats(
        Object.fromEntries(
          Object.entries(slots).map(([slot, itemId]) => [slot, { itemId, count: 1 }]),
        ) as never,
        lookup,
      ),
    );

  it("Ranger's Pry-Axe: one hand, chops and pries; the off hand stays free for a light", () => {
    const def = content.require(ItemType, 'item.rangers-pry-axe');
    expect(def.twoHanded).toBe(false);
    expect(def.toolKinds).toEqual(['CHOPPING', 'PRYING']);
    const s = wearing({ MAIN_HAND: 'item.rangers-pry-axe', OFF_HAND: 'item.torch' });
    expect(s).toMatchObject({ DAMAGE: 8, ATTACK_SPEED: 1.1, REACH: 1.5 });
  });

  it("Drowned Man's Waders: slower on foot, about a third more stamina", () => {
    const s = wearing({ FEET: 'item.drowned-mans-waders' });
    expect(s.MOVE_SPEED).toBeCloseTo(0.9);
    expect(s.STAMINA_MAX).toBe(100 + 35);
    expect(s.ARMOR).toBe(2);
  });

  it('Orchard Pruning Hook: two hands, the longest reach, weaker blows than the maul', () => {
    const s = wearing({ MAIN_HAND: 'item.orchard-pruning-hook' });
    const maul = wearing({ MAIN_HAND: 'item.splitting-maul' });
    expect(content.require(ItemType, 'item.orchard-pruning-hook').twoHanded).toBe(true);
    expect(s.REACH).toBe(2.6);
    expect(s.REACH).toBeGreaterThan(maul.REACH);
    expect(s.DAMAGE).toBeLessThan(maul.DAMAGE);
  });

  describe('Orchard Pruning Hook reach', () => {
    const config = DEFAULT_COMBAT;
    const weapons = createWeaponLookup(content, config.unarmedMoveset, 1);
    const stats = wearing({ MAIN_HAND: 'item.orchard-pruning-hook' });
    const weapon = weapons.forItem('item.orchard-pruning-hook');
    // A player swinging at a snot-meat, the hit system's way: from the shoulder, at the target's
    // height, straight at it.
    const feetY = 0;
    const height = 2 * (DEFAULT_CHARACTER.halfHeight + DEFAULT_CHARACTER.radius);
    const shoulderY = height * config.strikeHeightFraction;
    const foe = content.require(EnemyType, 'enemy.snot-meat').body;
    const at = (distance: number): Hitbox => ({ x: 0, y: 0, z: -distance, ...foe });
    const lands = (kind: 'LIGHT' | 'HEAVY', distance: number): boolean => {
      const attack = resolveAttack(kind, weapon, stats);
      const body = at(distance);
      const y = strikeHeight(
        { feetY, shoulderY, reach: attack.reach, hitRadius: attack.hitRadius },
        body,
      );
      const origin = { x: 0, y, z: 0 };
      for (let i = 0; i < attack.active; i++) {
        if (sweepStrike(origin, attack, 0, i, body, config)) return true;
      }
      return false;
    };

    it('a blow lands on a foe standing 2.6 m away', () => {
      expect(lands('LIGHT', 2.6)).toBe(true);
      expect(lands('HEAVY', 2.6)).toBe(true);
    });

    it('a foe that has closed inside 1 m can still be hit', () => {
      for (const d of [0.9, 0.6, 0.4]) {
        expect(lands('LIGHT', d), `light at ${d} m`).toBe(true);
        expect(lands('HEAVY', d), `heavy at ${d} m`).toBe(true);
      }
    });

    it('reaches farther than the maul, and no farther than its own length', () => {
      const maul = resolveAttack(
        'LIGHT',
        weapons.forItem('item.splitting-maul'),
        wearing({
          MAIN_HAND: 'item.splitting-maul',
        }),
      );
      const past = maul.reach + maul.hitRadius + foe.radius + 0.2;
      expect(lands('LIGHT', past)).toBe(true);
      const attack = resolveAttack('LIGHT', weapon, stats);
      expect(lands('LIGHT', attack.reach + attack.hitRadius + foe.radius + 0.05)).toBe(false);
    });
  });

  it('Cairnstone Coat: the most armor, slow, and short of breath', () => {
    const s = wearing({ BODY: 'item.cairnstone-coat' });
    expect(s.ARMOR).toBe(6);
    expect(s.MOVE_SPEED).toBeCloseTo(0.88);
    expect(s.STAMINA_MAX).toBe(80);
  });

  it('Heartwood Sliver: fastest and longest-winded, and every worn armor counts for nothing', () => {
    const s = wearing({
      TRINKET_1: 'item.heartwood-sliver',
      BODY: 'item.cairnstone-coat',
      FEET: 'item.hiking-boots',
    });
    expect(s.ARMOR).toBe(0);
    const alone = wearing({ TRINKET_1: 'item.heartwood-sliver' });
    expect(alone.MOVE_SPEED).toBeCloseTo(1.2);
    expect(alone.STAMINA_MAX).toBe(140);
  });

  it('one of each rarity above UNCOMMON, at the ring the bible gives it', () => {
    const rarities = [
      'rangers-pry-axe',
      'drowned-mans-waders',
      'orchard-pruning-hook',
      'cairnstone-coat',
      'heartwood-sliver',
    ].map((n) => content.require(ItemType, `item.${n}`).rarity);
    expect(rarities).toEqual(['RARE', 'RARE', 'EPIC', 'EPIC', 'LEGENDARY']);
  });

  it('the waders, the coat and the hook drop nowhere until the figure wears and holds them', () => {
    const roller = createLootRoller(content);
    const rng = createRng('not-worn-yet');
    for (const table of ['loot-table.gear', 'loot-table.cabin-chest']) {
      for (let ring = 1; ring <= 5; ring++) {
        for (let i = 0; i < 2000; i++) {
          const ctx = { ring, phase: 'DAY' as const, inLight: true, mark: 0 };
          for (const d of roller.roll(table, ctx, rng)) {
            expect(d.itemId).not.toBe('item.drowned-mans-waders');
            expect(d.itemId).not.toBe('item.cairnstone-coat');
            expect(d.itemId).not.toBe('item.orchard-pruning-hook');
          }
        }
      }
    }
  });

  it('out in the forest, each is found from its ring on and never nearer camp', () => {
    const roller = createLootRoller(content);
    const rng = createRng('higher-tier-rings');
    const from: Record<string, number> = {
      'item.rangers-pry-axe': 3,
      'item.heartwood-sliver': 5,
    };
    for (let ring = 1; ring <= 5; ring++) {
      const seen = new Set<string>();
      for (let i = 0; i < 3000; i++) {
        const ctx = { ring, phase: 'DAY' as const, inLight: true, mark: 0 };
        for (const d of roller.roll('loot-table.gear', ctx, rng)) seen.add(d.itemId);
      }
      for (const [item, first] of Object.entries(from)) {
        expect(seen.has(item), `${item} in ring ${ring}`).toBe(ring >= first);
      }
    }
  });
});
