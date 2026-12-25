import LootTableType from '../../types/loot-table';

/** A prised-open crate at a point of interest: mostly stores, now and then some gear. */
export default LootTableType.define({
  id: 'loot-table.supply-crate',
  rolls: [1, 2],
  entries: [
    { table: 'loot-table.camp-supplies', weight: 4 },
    { table: 'loot-table.salvage', weight: 4 },
    { table: 'loot-table.gear', weight: 2 },
    { nothing: true, weight: 1 },
  ],
});
