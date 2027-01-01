import LootTableType from '../../types/loot-table';

/** The cabin chest's NORMAL tier (#485): a useful handful. */
export default LootTableType.define({
  id: 'loot-table.cabin-chest-normal',
  rolls: [1, 1],
  entries: [
    { kind: 'ITEM', item: 'item.flashlight-battery', count: [2, 3], weight: 3 },
    { kind: 'ITEM', item: 'item.marshmallow', count: [2, 4], weight: 2 },
    { kind: 'ITEM', item: 'item.scrap-metal', count: [2, 3], weight: 2 },
    { kind: 'ITEM', item: 'item.torch', count: [1, 1], weight: 1 },
  ],
});
