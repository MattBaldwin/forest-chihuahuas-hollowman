import LootTableType from '../../types/loot-table';

/** The cabin chest's LEGENDARY tier (#485): the one legendary thing. */
export default LootTableType.define({
  id: 'loot-table.cabin-chest-legendary',
  rolls: [1, 1],
  entries: [{ kind: 'ITEM', item: 'item.heartwood-sliver', count: [1, 1], weight: 1 }],
});
