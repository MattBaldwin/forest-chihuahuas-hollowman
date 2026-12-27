import LootTableType from '../../types/loot-table';

/** An overturned cooler: whatever food the thing that tipped it left behind. */
export default LootTableType.define({
  id: 'loot-table.cooler',
  rolls: [1, 2],
  entries: [
    { kind: 'ITEM', item: 'item.marshmallow', count: [2, 6], weight: 5 },
    { kind: 'ITEM', item: 'item.flashlight-battery', count: [1, 2], weight: 1 },
    { kind: 'TABLE', table: 'loot-table.camp-supplies', weight: 1 },
    { kind: 'NOTHING', weight: 2 },
  ],
});
