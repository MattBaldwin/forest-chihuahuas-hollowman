import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.bone',
  name: 'Bone',
  description: 'Picked clean. Best not to ask by what.',
  rarity: 'NORMAL',
  category: 'RESOURCE',
  stackSize: 20,
  weight: 0.3,
  usableBy: 'PLAYER',
  asset: 'models/items/bone',
});
