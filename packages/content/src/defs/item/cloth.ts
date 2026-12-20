import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.cloth',
  name: 'Cloth',
  description: 'Torn from old tents and sleeping bags.',
  rarity: 'NORMAL',
  category: 'RESOURCE',
  stackSize: 20,
  weight: 0.2,
  usableBy: 'PLAYER',
  asset: 'models/items/cloth',
});
