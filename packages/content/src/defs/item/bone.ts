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
  icon: {
    paths: [
      'M8.56 13.96L13.96 8.56A2.1 2.1 0 1 1 16.92 7.08A2.1 2.1 0 1 1 15.44 10.04L10.04 15.44A2.1 2.1 0 1 1 7.08 16.92A2.1 2.1 0 1 1 8.56 13.96Z',
    ],
  },
});
