import LootTableType from '../../types/loot-table';

/**
 * What a Hollowed leaves when it falls: scraps of who it was. For the enemies' `lootTable` (#46);
 * nothing uses it until they exist.
 */
export default LootTableType.define({
  id: 'loot-table.hollowed-remains',
  entries: [
    { kind: 'ITEM', item: 'item.bone', count: [1, 2], weight: 3 },
    { kind: 'ITEM', item: 'item.cloth', count: [1, 2], weight: 3 },
    { kind: 'TABLE', table: 'loot-table.camp-supplies', weight: 1 },
    { kind: 'TABLE', table: 'loot-table.gear', weight: 1, minRing: 2 },
    { kind: 'NOTHING', weight: 4 },
  ],
});
