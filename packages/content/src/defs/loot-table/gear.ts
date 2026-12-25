import LootTableType from '../../types/loot-table';

/**
 * Something to wear or swing. The sim weights each line by the item's rarity for the ring, so the
 * uncommon pieces turn up more often further out. Gear for later stages joins here (#307, #74).
 */
export default LootTableType.define({
  id: 'loot-table.gear',
  entries: [
    { item: 'item.work-gloves', weight: 3 },
    { item: 'item.camp-jacket', weight: 3 },
    { item: 'item.hiking-boots', weight: 2 },
    { item: 'item.lucky-acorn', weight: 2 },
    { item: 'item.splitting-maul', weight: 2, minRing: 2 },
  ],
});
