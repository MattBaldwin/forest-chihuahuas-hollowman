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
});
