import LootTableType from '../../types/loot-table';

/**
 * The cabin chest's EPIC tier (#485): one epic thing. The Cairnstone Coat joins it once the
 * figure wears it.
 */
export default LootTableType.define({
  id: 'loot-table.cabin-chest-epic',
  rolls: [1, 1],
  entries: [{ kind: 'ITEM', item: 'item.orchard-pruning-hook', count: [1, 1], weight: 1 }],
});
