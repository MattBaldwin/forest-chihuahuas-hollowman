import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.hiking-boots',
  name: 'Hiking Boots',
  description: 'Broken in by someone else. Quiet on the leaf litter.',
  rarity: 'UNCOMMON',
  category: 'ARMOR',
  tier: 'IMPROVISED',
  stackSize: 1,
  weight: 1.1,
  usableBy: 'PLAYER',
  equipSlot: 'FEET',
  stats: { ARMOR: 1 },
  modifiers: [{ stat: 'MOVE_SPEED', op: 'MULTIPLY', value: 1.05 }],
  asset: 'models/items/hiking-boots',
  icon: {
    paths: ['M7 4h5v8l6 2.5c1.3.6 2 1.6 2 2.9V19H5V14l2-1Z', 'M5 17h15', 'M9.5 7H12M9.5 10H12'],
  },
});
