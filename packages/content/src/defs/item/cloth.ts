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
  icon: {
    paths: [
      'M5 4h14v11.5l-1.6 1.4-1.4-1.2-1.5 1.5-1.5-1.3-1.6 1.4-1.4-1.3-1.6 1.4-1.4-1.2-1.4 1.1Z',
      'M15 4c0 1.8.5 3.2 1.4 4.2s2.2 1.4 2.6 1.4',
      'M9 17v3',
      'M14.5 16.9v2.4',
    ],
  },
});
