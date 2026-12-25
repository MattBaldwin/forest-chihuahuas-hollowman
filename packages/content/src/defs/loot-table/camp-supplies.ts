import LootTableType from '../../types/loot-table';

/** What campers packed: food, batteries, a torch, rags. Nested in the containers' tables. */
export default LootTableType.define({
  id: 'loot-table.camp-supplies',
  entries: [
    { kind: 'ITEM', item: 'item.marshmallow', count: [1, 4], weight: 4 },
    { kind: 'ITEM', item: 'item.flashlight-battery', count: [1, 2], weight: 3 },
    { kind: 'ITEM', item: 'item.cloth', count: [1, 2], weight: 2 },
    { kind: 'ITEM', item: 'item.torch', weight: 1 },
  ],
});
