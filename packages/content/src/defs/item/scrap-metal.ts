import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.scrap-metal',
  name: 'Scrap Metal',
  description: 'Bent nails, can lids and a rusted hinge or two.',
  rarity: 'NORMAL',
  category: 'RESOURCE',
  stackSize: 20,
  weight: 0.8,
  usableBy: 'PLAYER',
  asset: 'models/items/scrap-metal',
});
