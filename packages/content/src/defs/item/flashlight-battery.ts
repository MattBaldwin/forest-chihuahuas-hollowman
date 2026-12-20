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
});
