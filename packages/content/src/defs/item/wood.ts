import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.wood',
  name: 'Wood',
  description: 'Split deadfall. Feeds the fire and every build at camp.',
  rarity: 'NORMAL',
  category: 'RESOURCE',
  stackSize: 20,
  weight: 1,
  usableBy: 'PLAYER',
  asset: 'models/items/wood',
});
