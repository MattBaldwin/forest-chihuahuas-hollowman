import ProgressionType from '../../types/progression';

// Perks (agent's choice, #43; tunable in the balance pass). Every level adds stamina; even levels
// hit a little harder, odd levels shrug off a little more; every fifth level is a step quicker.
const STAMINA_4 = { stat: 'STAMINA_MAX', op: 'ADD', value: 4 } as const;
const DAMAGE_QUARTER = { stat: 'DAMAGE', op: 'ADD', value: 0.25 } as const;
const ARMOR_HALF = { stat: 'ARMOR', op: 'ADD', value: 0.5 } as const;
const SPEED_2PCT = { stat: 'MOVE_SPEED', op: 'MULTIPLY', value: 1.02 } as const;

/**
 * Player XP and levels (#43). The curve reaches level 20 at 6,670 XP (roughly 60 × (level − 1)^1.6),
 * so a Standard session's fights, finds and camp upgrades carry a group into the high teens.
 * Kill XP doubles with each enemy tier (tier = the zone ring an enemy belongs to; 6 = a boss).
 */
export default ProgressionType.define({
  id: 'progression.player',
  levels: [
    { xp: 0 }, // level 1: where everyone starts
    { xp: 60, perks: [STAMINA_4, DAMAGE_QUARTER] }, // level 2
    { xp: 180, perks: [STAMINA_4, ARMOR_HALF] }, // level 3
    { xp: 350, perks: [STAMINA_4, DAMAGE_QUARTER] }, // level 4
    { xp: 550, perks: [STAMINA_4, ARMOR_HALF, SPEED_2PCT] }, // level 5
    { xp: 790, perks: [STAMINA_4, DAMAGE_QUARTER] }, // level 6
    { xp: 1050, perks: [STAMINA_4, ARMOR_HALF] }, // level 7
    { xp: 1350, perks: [STAMINA_4, DAMAGE_QUARTER] }, // level 8
    { xp: 1670, perks: [STAMINA_4, ARMOR_HALF] }, // level 9
    { xp: 2020, perks: [STAMINA_4, DAMAGE_QUARTER, SPEED_2PCT] }, // level 10
    { xp: 2390, perks: [STAMINA_4, ARMOR_HALF] }, // level 11
    { xp: 2780, perks: [STAMINA_4, DAMAGE_QUARTER] }, // level 12
    { xp: 3200, perks: [STAMINA_4, ARMOR_HALF] }, // level 13
    { xp: 3630, perks: [STAMINA_4, DAMAGE_QUARTER] }, // level 14
    { xp: 4090, perks: [STAMINA_4, ARMOR_HALF, SPEED_2PCT] }, // level 15
    { xp: 4570, perks: [STAMINA_4, DAMAGE_QUARTER] }, // level 16
    { xp: 5070, perks: [STAMINA_4, ARMOR_HALF] }, // level 17
    { xp: 5580, perks: [STAMINA_4, DAMAGE_QUARTER] }, // level 18
    { xp: 6120, perks: [STAMINA_4, ARMOR_HALF] }, // level 19
    { xp: 6670, perks: [STAMINA_4, DAMAGE_QUARTER, SPEED_2PCT] }, // level 20
  ],
  killXpByTier: [10, 25, 50, 100, 200, 1500],
  nightOutsideLightMultiplier: 1.5,
  poiDiscoveryXp: 30,
  recruitmentXpByRarity: { NORMAL: 40, UNCOMMON: 70, RARE: 120, EPIC: 200, LEGENDARY: 350 },
  // Tiers 2 → 6 (the camp starts at tier 1).
  campUpgradeXpByTier: [75, 125, 200, 300, 450],
});
