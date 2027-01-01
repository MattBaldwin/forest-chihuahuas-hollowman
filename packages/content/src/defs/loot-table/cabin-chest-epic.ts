import LootTableType from '../../types/loot-table';

/**
 * The cabin chest's EPIC tier (#485). Its items, the Orchard Pruning Hook and the Cairnstone Coat,
 * join once the figure can hold and wear them (the hook needs a two-handed grip). Until then it
 * gives a rare thing instead, so no roll of the chest comes up empty.
 */
export default LootTableType.define({
  id: 'loot-table.cabin-chest-epic',
  rolls: [1, 1],
  entries: [{ kind: 'TABLE', table: 'loot-table.cabin-chest-rare', weight: 1 }],
});
