/**
 * Stat aggregation: turns what a wearer has equipped (plus any other modifier sources, such as
 * chihuahua passives later) into the wearer's stats. Pure and data-driven: how each stat combines
 * is a rule in `StatRules`, never a branch on an item id.
 *
 * Order, for every stat:
 *   1. base value from the rule, combined with the equipped items' own `stats` by the rule's
 *      `source` (`SUM`, `MAX`, or `MAIN_HAND` = the main-hand item's value replaces the base);
 *   2. every `ADD` modifier is added;
 *   3. the result is multiplied by every `MULTIPLY` modifier.
 * Items are visited in `PLAYER_EQUIPMENT_SLOTS` order, so the result is deterministic.
 */
import { ITEM_STATS, type ItemStat, type StatModifier } from '@fch/content';
import { PLAYER_EQUIPMENT_SLOTS, type EquipmentState } from '@fch/protocol';

/** How equipped items' own stat values reach the wearer. */
export type StatSource = 'SUM' | 'MAX' | 'MAIN_HAND';

export interface StatRule {
  /** The wearer's value with nothing equipped. */
  readonly base: number;
  readonly source: StatSource;
}

export type StatRules = Readonly<Record<ItemStat, StatRule>>;

/** The wearer's stats: one number per item stat. */
export type CharacterStats = Record<ItemStat, number>;

/**
 * Default rules (agent's choice; balance may change the numbers). Weapon numbers come from the
 * main-hand item alone (an off-hand torch does not add its damage to the maul's); armour adds up;
 * the brightest light wins. `STAMINA_MAX`'s base is replaced by the movement config in the sim.
 */
export const DEFAULT_STAT_RULES: StatRules = {
  /** Unarmed: a punch. */
  DAMAGE: { base: 2, source: 'MAIN_HAND' },
  ATTACK_SPEED: { base: 1.5, source: 'MAIN_HAND' },
  REACH: { base: 0.9, source: 'MAIN_HAND' },
  THROW_RANGE: { base: 0, source: 'MAIN_HAND' },
  ARMOR: { base: 0, source: 'SUM' },
  LIGHT_RADIUS: { base: 0, source: 'MAX' },
  LIGHT_DURATION: { base: 0, source: 'MAX' },
  STAMINA_MAX: { base: 100, source: 'SUM' },
  MOVE_SPEED: { base: 1, source: 'SUM' },
};

/** What aggregation needs to know about an item definition. */
export interface StatItem {
  readonly stats: Readonly<Partial<Record<ItemStat, number>>>;
  readonly modifiers: readonly StatModifier[];
}

export type StatItemLookup = (itemId: string) => StatItem | undefined;

/**
 * The wearer's stats from their equipment and `extra` modifiers (from other sources).
 * Items whose definition no longer exists contribute nothing.
 */
export function aggregateStats(
  equipment: EquipmentState,
  lookup: StatItemLookup,
  rules: StatRules = DEFAULT_STAT_RULES,
  extra: readonly StatModifier[] = [],
): CharacterStats {
  const out = {} as CharacterStats;
  for (const stat of ITEM_STATS) out[stat] = rules[stat].base;
  const modifiers: StatModifier[] = [];
  for (const slot of PLAYER_EQUIPMENT_SLOTS) {
    const stack = equipment[slot];
    const def = stack && lookup(stack.itemId);
    if (!def) continue;
    for (const stat of ITEM_STATS) {
      const value = def.stats[stat];
      if (value === undefined) continue;
      const { source } = rules[stat];
      if (source === 'SUM') out[stat] += value;
      else if (source === 'MAX') out[stat] = Math.max(out[stat], value);
      else if (slot === 'MAIN_HAND') out[stat] = value;
    }
    modifiers.push(...def.modifiers);
  }
  modifiers.push(...extra);
  for (const m of modifiers) if (m.op === 'ADD') out[m.stat] += m.value;
  for (const m of modifiers) if (m.op === 'MULTIPLY') out[m.stat] *= m.value;
  return out;
}
