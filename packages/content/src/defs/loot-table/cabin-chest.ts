import LootTableType from '../../types/loot-table';

/**
 * A cabin's chest (#485): one roll, by tier, at fixed odds (the building's chest sets
 * `fixedOdds`). The published odds are NORMAL 40, UNCOMMON 30, RARE 18, EPIC 9, LEGENDARY 3
 * (docs/buildings.md).
 */
export default LootTableType.define({
  id: 'loot-table.cabin-chest',
  rolls: [1, 1],
  entries: [
    { kind: 'TABLE', table: 'loot-table.cabin-chest-normal', weight: 40 },
    { kind: 'TABLE', table: 'loot-table.cabin-chest-uncommon', weight: 30 },
    { kind: 'TABLE', table: 'loot-table.cabin-chest-rare', weight: 18 },
    { kind: 'TABLE', table: 'loot-table.cabin-chest-epic', weight: 9 },
    { kind: 'TABLE', table: 'loot-table.cabin-chest-legendary', weight: 3 },
  ],
});
