import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.marshmallow',
  name: 'Marshmallow',
  description: 'Slightly squashed. Chihuahuas will do anything for one.',
  rarity: 'NORMAL',
  category: 'CONSUMABLE',
  stackSize: 20,
  weight: 0.01,
  usableBy: 'BOTH',
  use: { consumed: true, effects: [{ kind: 'RESTORE', resource: 'STAMINA', amount: 35 }] },
  asset: 'models/items/marshmallow',
  icon: {
    paths: [
      'M8.83 9.51L12.51 5.83M18.17 11.49L14.49 15.17A1.6 4 -45 0 1 8.83 9.51',
      'M12.51 5.83A1.6 4 -45 1 1 18.17 11.49A1.6 4 -45 1 1 12.51 5.83',
      'M3.5 20.5L10.53 13.47',
      'M16.47 7.53L18.03 5.97',
    ],
  },
});
