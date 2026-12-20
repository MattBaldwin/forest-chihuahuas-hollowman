import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.stone',
  name: 'Stone',
  description: 'A fist-sized river stone, good for tools and walls.',
  rarity: 'NORMAL',
  category: 'RESOURCE',
  stackSize: 20,
  weight: 1.5,
  usableBy: 'PLAYER',
  asset: 'models/items/stone',
});
