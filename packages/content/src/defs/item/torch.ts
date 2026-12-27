import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.torch',
  name: 'Torch',
  description: 'Pitch-soaked fiber bound to a stick. Warm light, for a while.',
  rarity: 'NORMAL',
  category: 'LIGHT',
  tier: 'IMPROVISED',
  stackSize: 5,
  weight: 0.6,
  usableBy: 'PLAYER',
  // Lights a dead camp fire, and is spent doing it (#52).
  fire: { starter: true },
  equipSlot: 'OFF_HAND',
  stats: { LIGHT_RADIUS: 8, LIGHT_DURATION: 240, DAMAGE: 4 },
  asset: 'models/items/torch',
  icon: {
    paths: [
      'M10.5 11h3l-1 10h-1Z',
      'M12 3c2.2 2.2 3 3.8 3 5.2A3 3 0 0 1 12 11a3 3 0 0 1-3-2.8c0-1.4.8-2.6 1.8-3.4.1 1 .5 1.6 1.2 2C12 5.6 11.8 4.4 12 3Z',
    ],
  },
});
