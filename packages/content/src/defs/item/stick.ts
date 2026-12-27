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
  // Kindling: half a minute of fire (#52).
  fire: { fuelSeconds: 30 },
  equipSlot: 'MAIN_HAND',
  stats: { DAMAGE: 5, ATTACK_SPEED: 1.2, REACH: 1.4 },
  moveset: 'moveset.club',
  asset: 'models/items/stick',
  icon: {
    paths: [
      'M4.21 18.23L16.52 6.49A.7 .7 0 0 1 17.51 7.48L5.77 19.79A1.1 1.1 0 0 1 4.21 18.23Z',
      'M12.48 10.24L11.71 5.93',
      'M10.22 15.05L14.18 15.47',
    ],
  },
});
