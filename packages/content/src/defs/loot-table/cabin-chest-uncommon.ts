import LootTableType from '../../types/loot-table';

/** The cabin chest's UNCOMMON tier (#485): one good thing. */
export default LootTableType.define({
  id: 'loot-table.cabin-chest-uncommon',
  rolls: [1, 1],
  entries: [
    { kind: 'ITEM', item: 'item.hiking-boots', count: [1, 1], weight: 1 },
    { kind: 'ITEM', item: 'item.lucky-acorn', count: [1, 1], weight: 1 },
    { kind: 'ITEM', item: 'item.splitting-maul', count: [1, 1], weight: 1 },
  ],
});
