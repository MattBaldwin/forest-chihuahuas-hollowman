import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.work-gloves',
  name: 'Work Gloves',
  description: 'Cloth gloves stitched with fiber. Rough work, softer hands.',
  rarity: 'NORMAL',
  category: 'ARMOR',
  tier: 'IMPROVISED',
  stackSize: 1,
  weight: 0.2,
  usableBy: 'PLAYER',
  equipSlot: 'HANDS',
  stats: { ARMOR: 1 },
  asset: 'models/items/work-gloves',
  icon: {
    paths: [
      'M8 20v-4L5.5 12.5c-.8-1.1.6-2.4 1.6-1.5L8 12V5.5a1.2 1.2 0 0 1 2.4 0V10',
      'M10.4 10V4.5a1.2 1.2 0 0 1 2.4 0V10',
      'M12.8 10V5.5a1.2 1.2 0 0 1 2.4 0V10.5',
      'M15.2 10.5V7.5a1.2 1.2 0 0 1 2.4 0V15l-1.6 5Z',
      'M8 20h8',
    ],
  },
});
