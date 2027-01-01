import LootTableType from '../../types/loot-table';

/**
 * Something to wear or swing. The sim weights each line by the item's rarity for the ring, so the
 * uncommon pieces turn up more often further out. Gear for later stages joins here (#307, #74).
 */
export default LootTableType.define({
  id: 'loot-table.gear',
  entries: [
    { kind: 'ITEM', item: 'item.work-gloves', weight: 3 },
    { kind: 'ITEM', item: 'item.camp-jacket', weight: 3 },
    { kind: 'ITEM', item: 'item.hiking-boots', weight: 2 },
    { kind: 'ITEM', item: 'item.lucky-acorn', weight: 2 },
    { kind: 'ITEM', item: 'item.splitting-maul', weight: 2, minRing: 2 },
    // The higher tiers from the ring the bible gives their rarity (#485): rare from Drowned
    // Hollow (3), epic from The Bone Orchard (4), legendary only in Hollowheart (5). The
    // Drowned Man's Waders (3) and the Cairnstone Coat (4) join once the figure wears them.
    { kind: 'ITEM', item: 'item.rangers-pry-axe', weight: 1, minRing: 3 },
    { kind: 'ITEM', item: 'item.orchard-pruning-hook', weight: 1, minRing: 4 },
    { kind: 'ITEM', item: 'item.heartwood-sliver', weight: 1, minRing: 5 },
  ],
});
