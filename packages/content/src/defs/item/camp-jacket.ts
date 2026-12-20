import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.camp-jacket',
  name: 'Camp Jacket',
  description: 'Waxed canvas, patched at the elbows. Turns a scratch into a bruise.',
  rarity: 'NORMAL',
  category: 'ARMOR',
  tier: 'IMPROVISED',
  stackSize: 1,
  weight: 1.2,
  usableBy: 'PLAYER',
  equipSlot: 'BODY',
  stats: { ARMOR: 2 },
  asset: 'models/items/camp-jacket',
});
