import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.flashlight-battery',
  name: 'Flashlight Battery',
  description: 'A D cell. Hopefully not a dead one.',
  rarity: 'NORMAL',
  category: 'CONSUMABLE',
  stackSize: 10,
  weight: 0.14,
  usableBy: 'PLAYER',
  use: { consumed: true, effects: [{ kind: 'RESTORE', resource: 'LIGHT_CHARGE', amount: 100 }] },
  asset: 'models/items/flashlight-battery',
  icon: {
    paths: [
      'M8.5 7h7a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z',
      'M10.5 7V4.5h3V7',
      'M7.5 11h9',
      'M12 14v4M10 16h4',
    ],
  },
});
