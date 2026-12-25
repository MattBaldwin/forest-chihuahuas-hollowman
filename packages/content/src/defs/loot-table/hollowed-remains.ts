import LootTableType from '../../types/loot-table';

/**
 * What a Hollowed leaves when it falls: scraps of who it was. For the enemies' `lootTable` (#46);
 * nothing uses it until they exist.
 */
export default LootTableType.define({
  id: 'loot-table.hollowed-remains',
  entries: [
    { item: 'item.bone', count: [1, 2], weight: 3 },
    { item: 'item.cloth', count: [1, 2], weight: 3 },
    { table: 'loot-table.camp-supplies', weight: 1 },
    { table: 'loot-table.gear', weight: 1, minRing: 2 },
    { nothing: true, weight: 4 },
  ],
});
