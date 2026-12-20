import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.stick',
  name: 'Stick',
  description: 'A stout branch. Better than bare hands, barely.',
  rarity: 'NORMAL',
  category: 'WEAPON',
  tier: 'IMPROVISED',
  stackSize: 10,
  weight: 0.4,
  usableBy: 'PLAYER',
  equipSlot: 'MAIN_HAND',
  stats: { DAMAGE: 5, ATTACK_SPEED: 1.2, REACH: 1.4 },
  moveset: 'moveset.club',
  asset: 'models/items/stick',
});
