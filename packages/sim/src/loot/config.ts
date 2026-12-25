import type { Rarity } from '@fch/content';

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
  /**
   * Seconds loot lies on the ground before it rots away. Only common loot rots: items of
   * `keepFrom` or rarer, and anything a table's `guaranteed` line gave, stay. Rotting is per drop
   * and opt-in, so player drops and the death pack (#42) never rot.
   */
  despawnSeconds: number;
  /** The rarest loot that still rots is one step below this. */
  keepFrom: Rarity;
  /** How far from a body the drops land, metres (all the way round). */
  scatter: { min: number; max: number };
  /**
   * Where a container's finds land (#37): beside it, on its two sides as its searcher sees it,
   * `side` degrees off the line from the container to the searcher (each side within `spread`
   * degrees), `distance` metres out. Off that line, they land neither between the searcher and
   * the container (under a third-person camera, behind the player's legs) nor behind it; a little
   * beyond its centre (over 90°), so on a phone they show above the container's base, clear of
   * the touch buttons below it.
   */
  containerSpill: { side: number; spread: number; distance: { min: number; max: number } };
}

export const DEFAULT_LOOT: LootConfig = {
  aboveTier: 0.12,
  belowTier: 0.7,
  nightDark: 1.5,
  perMark: 0,
  despawnSeconds: 300,
  keepFrom: 'RARE',
  scatter: { min: 0.55, max: 0.95 },
  containerSpill: { side: 100, spread: 15, distance: { min: 0.55, max: 0.7 } },
};
