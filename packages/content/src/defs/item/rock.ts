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
});
