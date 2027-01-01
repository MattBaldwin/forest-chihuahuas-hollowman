import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.rangers-pry-axe',
  name: "Ranger's Pry-Axe",
  description:
    'A hatchet head with a pry bar forged onto the back. One hand for the work, one for the light.',
  rarity: 'RARE',
  category: 'WEAPON',
  tier: 'FORGED',
  stackSize: 1,
  weight: 1.4,
  usableBy: 'PLAYER',
  equipSlot: 'MAIN_HAND',
  stats: { DAMAGE: 8, ATTACK_SPEED: 1.1, REACH: 1.5 },
  moveset: 'moveset.club',
  toolKinds: ['CHOPPING', 'PRYING'],
  asset: 'models/items/rangers-pry-axe',
  icon: { paths: ['M6 20 15 6', 'M12 5.5c2-1.6 4.6-1.5 6.5.4L15.8 9.5 12 7.5Z', 'M15 6l3.5-2.5'] },
});
