import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { RARITIES } from '../schema/primitives';
import { StatModifier } from './item';

/** Highest enemy tier the kill table may cover (a sanity bound, not a design limit). */
export const MAX_ENEMY_TIER = 10;
/** Highest level a curve may define (a sanity bound for typos). */
export const MAX_LEVEL = 99;

/**
 * One level of the curve. `xp` is the total XP needed to reach it (level 1 needs 0); `perks` are
 * the stat modifiers the level grants, kept from then on (they stack with every earlier level's).
 */
export const LevelDef = z.object({
  xp: z.number().int().nonnegative(),
  perks: z.array(StatModifier).default([]),
});
export type LevelDef = z.infer<typeof LevelDef>;

type ProgressionFields = { id: string; levels: readonly { xp: number }[] };

/**
 * One progression per game (the sim reads the only one), and its curve starts at 0 XP for level 1
 * and rises strictly, so every XP total maps to exactly one level.
 */
export function checkProgressions(defs: readonly ProgressionFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  if (defs.length !== 1)
    out.push({ message: `Need exactly one progression, found ${defs.length}` });
  for (const def of defs) {
    if (def.levels[0]?.xp !== 0) {
      out.push({ id: def.id, path: ['levels', 0, 'xp'], message: 'Level 1 must need 0 XP' });
    }
    def.levels.forEach((level, i) => {
      const prev = def.levels[i - 1];
      if (prev && level.xp <= prev.xp) {
        out.push({
          id: def.id,
          path: ['levels', i, 'xp'],
          message: `Level ${i + 1} must need more XP than level ${i} (${prev.xp})`,
        });
      }
    });
  }
  return out;
}

/**
 * How players earn XP and what levels give (bible → Combat: "XP and levels for players"; #43).
 * Every number is tunable for the balance pass without touching code: the sim's progression
 * rules read this definition and never branch on an enemy, POI, chihuahua or camp id.
 */
const ProgressionType = defineContentType(
  'progression',
  z.object({
    /** The level curve, level 1 first. The last entry is the level cap. */
    levels: z.array(LevelDef).min(2).max(MAX_LEVEL),
    /** XP for a kill, by the enemy's tier (index 0 = tier 1). Enemies without a tier give none. */
    killXpByTier: z.array(z.number().int().nonnegative()).min(1).max(MAX_ENEMY_TIER),
    /**
     * Kill XP is multiplied by this when the killer is outside the light at NIGHT (bible →
     * Campfire rule: "Fighting outside the light at night gives more XP").
     */
    nightOutsideLightMultiplier: z.number().min(1).max(10),
    /** XP for reaching a point of interest for the first time (per player). */
    poiDiscoveryXp: z.number().int().nonnegative(),
    /** XP for recruiting a chihuahua, by its rarity. */
    recruitmentXpByRarity: z.strictObject(
      Object.fromEntries(RARITIES.map((r) => [r, z.number().int().nonnegative()])) as Record<
        (typeof RARITIES)[number],
        z.ZodNumber
      >,
    ),
    /**
     * XP every player gets when the shared camp reaches a tier, by that tier (index 0 = tier 2:
     * tier 1 is where the camp starts). A tier past the end of the list uses its last value.
     */
    campUpgradeXpByTier: z.array(z.number().int().nonnegative()).min(1),
  }),
  { check: checkProgressions },
);
export default ProgressionType;
export type ProgressionDef = ContentOf<typeof ProgressionType>;
