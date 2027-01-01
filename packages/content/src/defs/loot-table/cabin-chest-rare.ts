import LootTableType from '../../types/loot-table';

/**
 * The cabin chest's RARE tier (#485): one rare thing. The Drowned Man's Waders join it once the
 * figure wears them.
 */
export default LootTableType.define({
  id: 'loot-table.cabin-chest-rare',
  rolls: [1, 1],
  entries: [{ kind: 'ITEM', item: 'item.rangers-pry-axe', count: [1, 1], weight: 1 }],
});
