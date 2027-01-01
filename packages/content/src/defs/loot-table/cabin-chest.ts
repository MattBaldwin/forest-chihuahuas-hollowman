import LootTableType from '../../types/loot-table';

/**
 * A cabin's chest (#485): one roll, by tier, at fixed odds (the building's chest sets
 * `fixedOdds`). The published odds are NORMAL 40, UNCOMMON 30, RARE 18, EPIC 9, LEGENDARY 3
 * (docs/buildings.md). Only NORMAL and UNCOMMON items exist yet: the three higher tiers join
 * this table with their items (which need models and icons), keeping those weights.
 */
export default LootTableType.define({
  id: 'loot-table.cabin-chest',
  rolls: [1, 1],
  entries: [
    { kind: 'TABLE', table: 'loot-table.cabin-chest-normal', weight: 40 },
    { kind: 'TABLE', table: 'loot-table.cabin-chest-uncommon', weight: 30 },
  ],
});
