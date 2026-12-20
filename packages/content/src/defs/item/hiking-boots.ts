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
});
