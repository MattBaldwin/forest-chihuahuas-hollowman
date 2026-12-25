import LootTableType from '../../types/loot-table';

/** What campers packed: food, batteries, a torch, rags. Nested in the containers' tables. */
export default LootTableType.define({
  id: 'loot-table.camp-supplies',
  entries: [
    { item: 'item.marshmallow', count: [1, 4], weight: 4 },
    { item: 'item.flashlight-battery', count: [1, 2], weight: 3 },
    { item: 'item.cloth', count: [1, 2], weight: 2 },
    { item: 'item.torch', weight: 1 },
  ],
});
