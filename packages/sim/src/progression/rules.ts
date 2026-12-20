/**
 * Player XP and levelling rules (#43), as pure functions over the content's `progression`
 * definition. Nothing here branches on a content id: a kill is worth its enemy's tier, a recruit
 * its chihuahua's rarity, a camp upgrade the tier it reached.
 */
import type { ProgressionDef, Rarity, StatModifier } from '@fch/content';
import type { ProgressionState } from '@fch/protocol';

/** What the rules read from the content definition. */
export type ProgressionRules = Pick<
  ProgressionDef,
  | 'levels'
  | 'killXpByTier'
  | 'nightOutsideLightMultiplier'
  | 'poiDiscoveryXp'
  | 'recruitmentXpByRarity'
  | 'campUpgradeXpByTier'
>;

/** The level a total of `xp` reaches (1 at 0 XP; never above the cap). */
export function levelForXp(rules: ProgressionRules, xp: number): number {
  let level = 1;
  for (let i = 1; i < rules.levels.length; i++) {
    if (xp >= (rules.levels[i] as { xp: number }).xp) level = i + 1;
    else break;
  }
  return level;
}

/** The progression a player with `xp` total has: level and the thresholds around it. */
export function progressionFor(rules: ProgressionRules, xp: number): ProgressionState {
  const level = levelForXp(rules, xp);
  const next = rules.levels[level];
  return {
    xp,
    level,
    levelXp: (rules.levels[level - 1] as { xp: number }).xp,
    nextLevelXp: next ? next.xp : null,
  };
}

/** Every perk levels 2..`level` grant (they stack), in level order. */
export function perksForLevel(rules: ProgressionRules, level: number): StatModifier[] {
  const out: StatModifier[] = [];
  for (let i = 0; i < Math.min(level, rules.levels.length); i++) {
    out.push(...(rules.levels[i]?.perks ?? []));
  }
  return out;
}

/** Whether a kill counts for the night bonus: it is NIGHT and the killer stands outside the light. */
export interface KillCircumstances {
  readonly night: boolean;
  readonly inLight: boolean;
}

/** The multiplier a kill gets under `circumstances` (1 when no bonus applies). */
export function killMultiplier(rules: ProgressionRules, circumstances: KillCircumstances): number {
  return circumstances.night && !circumstances.inLight ? rules.nightOutsideLightMultiplier : 1;
}

/**
 * Base XP for defeating an enemy of `tier` (1 = first entry). Tiers past the table use its last
 * entry; a missing, zero, negative or non-integer tier gives nothing (training targets, props).
 */
export function killXp(rules: ProgressionRules, tier: number | undefined): number {
  if (tier === undefined || !Number.isInteger(tier) || tier < 1) return 0;
  const table = rules.killXpByTier;
  return table[Math.min(tier, table.length) - 1] ?? 0;
}

/** XP for reaching a point of interest for the first time. */
export function poiXp(rules: ProgressionRules): number {
  return rules.poiDiscoveryXp;
}

/** XP for recruiting a chihuahua of `rarity`. */
export function recruitmentXp(rules: ProgressionRules, rarity: Rarity): number {
  return rules.recruitmentXpByRarity[rarity];
}

/**
 * XP every player gets when the camp reaches `tier` (2 = first upgrade; tiers past the table use
 * its last entry). Tier 1 and below are where the camp starts, so they give nothing.
 */
export function campUpgradeXp(rules: ProgressionRules, tier: number): number {
  if (!Number.isInteger(tier) || tier < 2) return 0;
  const table = rules.campUpgradeXpByTier;
  return table[Math.min(tier - 1, table.length) - 1] ?? 0;
}
