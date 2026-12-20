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
  icon: {
    paths: [
      'M5 18.5c0-1.4 3.1-2.5 7-2.5s7 1.1 7 2.5-3.1 2.5-7 2.5-7-1.1-7-2.5Z',
      'M7 13.8c0-1.3 2.2-2.3 5-2.3s5 1 5 2.3-2.2 2.3-5 2.3-5-1-5-2.3Z',
      'M9 9.2c0-1.2 1.3-2.2 3-2.2s3 1 3 2.2-1.3 2.2-3 2.2-3-1-3-2.2Z',
    ],
  },
});
