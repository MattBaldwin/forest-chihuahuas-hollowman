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
  icon: {
    paths: [
      'M15.5 3.5l4.76 2.75v5.5L15.5 14.5l-4.76-2.75v-5.5Z',
      'M15.5 7a2 2 0 1 0 .01 0',
      'M3.5 13h6',
      'M6.5 13v4.5l3 3',
    ],
  },
});
