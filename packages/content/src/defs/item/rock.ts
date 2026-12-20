import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.rock',
  name: 'Rock',
  description: 'Heavy enough to hurt, small enough to throw.',
  rarity: 'NORMAL',
  category: 'WEAPON',
  tier: 'IMPROVISED',
  stackSize: 10,
  weight: 0.5,
  usableBy: 'PLAYER',
  equipSlot: 'MAIN_HAND',
  stats: { DAMAGE: 6, ATTACK_SPEED: 0.8, THROW_RANGE: 15 },
  moveset: 'moveset.hand-stone',
  asset: 'models/items/rock',
  icon: {
    paths: [
      'M6 16.5 7.2 10l4.6-3.6 5.6 1.4 2.3 5.4-2.6 4.6H9.4Z',
      'M11.8 6.4 11 11.5l3.6 2.3',
      'M11 11.5 7.2 10',
      'M2.5 9h2M2 12.5h2.5M3 16h2',
    ],
  },
});
