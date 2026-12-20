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
});
