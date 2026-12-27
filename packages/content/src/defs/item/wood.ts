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
  // Two minutes of fire at tier 1's rate (#52).
  fire: { fuelSeconds: 120 },
  asset: 'models/items/wood',
  icon: {
    paths: [
      'M4 15.5 13 7l3.5 3.5-9 8.5Z',
      'M8 10.5 17 4l3 3.8-9 6.5',
      'M14.5 16.5H20v3.5h-5.5Z',
      'M5.5 17.5l1.8 1.8',
    ],
  },
});
