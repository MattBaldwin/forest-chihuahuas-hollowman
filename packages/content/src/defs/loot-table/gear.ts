import LootTableType from '../../types/loot-table';

/**
 * Something to wear or swing. The sim weights each line by the item's rarity for the ring, so the
 * uncommon pieces turn up more often further out. Gear for later stages joins here (#307, #74).
 * The splitting maul is left out until a hand can hold it (a two-handed hold, the combat lane's):
 * found now, it would be swung unseen (#421). Midway and Endgame equip the stick in its place:
 * undo all three together.
 */
export default LootTableType.define({
  id: 'loot-table.gear',
  entries: [
    { kind: 'ITEM', item: 'item.work-gloves', weight: 3 },
    { kind: 'ITEM', item: 'item.camp-jacket', weight: 3 },
    { kind: 'ITEM', item: 'item.hiking-boots', weight: 2 },
    { kind: 'ITEM', item: 'item.lucky-acorn', weight: 2 },
  ],
});
