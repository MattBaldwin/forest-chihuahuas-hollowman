import LootTableType from '../../types/loot-table';

/** A camper's dropped pack: always a rag or two, then what they carried. */
export default LootTableType.define({
  id: 'loot-table.backpack',
  guaranteed: [{ item: 'item.cloth', count: [1, 2] }],
  rolls: [1, 2],
  entries: [
    { table: 'loot-table.camp-supplies', weight: 4 },
    { table: 'loot-table.gear', weight: 3 },
    { nothing: true, weight: 2 },
  ],
});
