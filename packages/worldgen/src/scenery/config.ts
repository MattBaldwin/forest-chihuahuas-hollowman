/**
 * Thresholds for the point-of-interest variety metric (bible Non-Negotiable #16). A ring is
 * "dominated" when one kind takes more than `maxShareInRing` of its sites in a world, or more
 * than `maxShareOverSeeds` of its sites summed over many worlds.
 */
export const POI_VARIETY = {
  maxShareInRing: 0.5,
  maxShareOverSeeds: 0.4,
  /** Rings need at least this many sites for the per-world share to count. */
  minSitesForShare: 4,
} as const;
