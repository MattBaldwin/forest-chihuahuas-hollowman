import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.torch',
  name: 'Torch',
  description: 'Pitch-soaked cloth on a stick. Warm light, for a while.',
  rarity: 'NORMAL',
  category: 'LIGHT',
  tier: 'IMPROVISED',
  stackSize: 5,
  weight: 0.6,
  usableBy: 'PLAYER',
  equipSlot: 'OFF_HAND',
  stats: { LIGHT_RADIUS: 8, LIGHT_DURATION: 240, DAMAGE: 4 },
  asset: 'models/items/torch',
});
