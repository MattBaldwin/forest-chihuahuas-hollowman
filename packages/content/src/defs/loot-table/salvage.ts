import LootTableType from '../../types/loot-table';

/** Crafting stock scavenged from wrecks and stores. Nested in the containers' tables. */
export default LootTableType.define({
  id: 'loot-table.salvage',
  entries: [
    { item: 'item.scrap-metal', count: [1, 3], weight: 3 },
    { item: 'item.cloth', count: [1, 3], weight: 2 },
    { item: 'item.fiber', count: [2, 4], weight: 2 },
    { item: 'item.stone', count: [1, 3], weight: 1 },
  ],
});
