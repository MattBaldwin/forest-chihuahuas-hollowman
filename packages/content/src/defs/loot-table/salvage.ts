import LootTableType from '../../types/loot-table';

/** Crafting stock scavenged from wrecks and stores. Nested in the containers' tables. */
export default LootTableType.define({
  id: 'loot-table.salvage',
  entries: [
    { kind: 'ITEM', item: 'item.scrap-metal', count: [1, 3], weight: 3 },
    { kind: 'ITEM', item: 'item.cloth', count: [1, 3], weight: 2 },
    { kind: 'ITEM', item: 'item.fiber', count: [2, 4], weight: 2 },
    { kind: 'ITEM', item: 'item.stone', count: [1, 3], weight: 1 },
  ],
});
