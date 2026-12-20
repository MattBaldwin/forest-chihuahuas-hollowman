import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.fiber',
  name: 'Fiber',
  description: 'Twisted plant fibre for cord, bindings and bandages.',
  rarity: 'NORMAL',
  category: 'RESOURCE',
  stackSize: 40,
  weight: 0.1,
  usableBy: 'PLAYER',
  asset: 'models/items/fiber',
});
