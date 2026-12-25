/**
 * Loot tuning (#37). Rules live in `roll.ts` and `loot.ts`; these are the numbers. Agent's
 * choice, recorded on the issue.
 */
export interface LootConfig {
  /**
   * Weight factor per rarity step an item is above the ring's loot tier (the zone's `lootTier`):
   * 0.12 makes an item one step rarer than the ring about 8 times less likely than at home.
   */
  aboveTier: number;
  /**
   * Weight factor per rarity step an item is below the ring's tier, so deeper rings lean to their
   * own rarity rather than only adding rare finds on top of common ones.
   */
  belowTier: number;
  /** Weight factor for every rarity above NORMAL at night outside firelight (bible: rarer loot). */
  nightDark: number;
  /** Extra weight factor per point of Mark for rarities above NORMAL; 0 until Mark exists (#51). */
  perMark: number;
  /** Seconds loot lies on the ground before it rots away. Player drops never despawn. */
  despawnSeconds: number;
  /** How far from a container or a body the finds land, metres. */
  scatter: { min: number; max: number };
}

export const DEFAULT_LOOT: LootConfig = {
  aboveTier: 0.12,
  belowTier: 0.7,
  nightDark: 1.5,
  perMark: 0,
  despawnSeconds: 300,
  scatter: { min: 0.55, max: 0.95 },
};
