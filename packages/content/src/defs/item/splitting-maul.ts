import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.splitting-maul',
  name: 'Splitting Maul',
  description: 'Meant for firewood. Slow, heavy, and it needs both hands.',
  rarity: 'UNCOMMON',
  category: 'WEAPON',
  tier: 'IMPROVISED',
  stackSize: 1,
  weight: 3.6,
  usableBy: 'PLAYER',
  equipSlot: 'MAIN_HAND',
  twoHanded: true,
  stats: { DAMAGE: 14, ATTACK_SPEED: 0.6, REACH: 1.8 },
  moveset: 'moveset.heavy-two-handed',
  toolKinds: ['CHOPPING'],
  modifiers: [{ stat: 'MOVE_SPEED', op: 'MULTIPLY', value: 0.95 }],
  asset: 'models/items/splitting-maul',
  icon: {
    paths: [
      'M11.29 6.77 13.97 4.09 17.79 7.91 21.26 9.67 16.87 14.06 15.11 10.59Z',
      'M3.5 20.5 14.26 9.74',
      'M5.6 16.4l2 2M7.2 14.8l2 2',
    ],
  },
});
