import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.camp-jacket',
  name: 'Camp Jacket',
  description:
    'Layers of cloth stitched with fiber, patched at the elbows. Turns a scratch into a bruise.',
  rarity: 'NORMAL',
  category: 'ARMOR',
  tier: 'IMPROVISED',
  stackSize: 1,
  weight: 1.2,
  usableBy: 'PLAYER',
  equipSlot: 'BODY',
  stats: { ARMOR: 2 },
  asset: 'models/items/camp-jacket',
  icon: {
    paths: [
      'M9 4 5 6l-2 7 3 1 1-4v10h10V10l1 4 3-1-2-7-4-2',
      'M9 4c.6 1.4 1.6 2 3 2s2.4-.6 3-2',
      'M12 6v14',
    ],
  },
});
