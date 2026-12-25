import LootTableType from '../../types/loot-table';

/** A camper's dropped pack: always a rag or two, then what they carried. */
export default LootTableType.define({
  id: 'loot-table.backpack',
  guaranteed: [{ item: 'item.cloth', count: [1, 2] }],
  rolls: [1, 2],
  entries: [
    { kind: 'TABLE', table: 'loot-table.camp-supplies', weight: 4 },
    { kind: 'TABLE', table: 'loot-table.gear', weight: 3 },
    { kind: 'NOTHING', weight: 2 },
  ],
});
