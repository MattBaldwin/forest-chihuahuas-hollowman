import LootTableType from '../../types/loot-table';

/** A prised-open crate at a point of interest: mostly stores, now and then some gear. */
export default LootTableType.define({
  id: 'loot-table.supply-crate',
  rolls: [1, 2],
  entries: [
    { kind: 'TABLE', table: 'loot-table.camp-supplies', weight: 4 },
    { kind: 'TABLE', table: 'loot-table.salvage', weight: 4 },
    { kind: 'TABLE', table: 'loot-table.gear', weight: 2 },
    { kind: 'NOTHING', weight: 1 },
  ],
});
