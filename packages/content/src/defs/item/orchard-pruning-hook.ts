import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.orchard-pruning-hook',
  name: 'Orchard Pruning Hook',
  description:
    'A long pole with a curved blade, from a grey orchard. Keeps whatever it is at arm and pole.',
  rarity: 'EPIC',
  category: 'WEAPON',
  tier: 'FORGED',
  stackSize: 1,
  weight: 2.6,
  usableBy: 'PLAYER',
  equipSlot: 'MAIN_HAND',
  twoHanded: true,
  stats: { DAMAGE: 11, ATTACK_SPEED: 0.8, REACH: 2.6 },
  moveset: 'moveset.heavy-two-handed',
  toolKinds: ['CHOPPING'],
  asset: 'models/items/orchard-pruning-hook',
  icon: { paths: ['M4 21 16 7', 'M16 7c1-3 4-4 5.5-2.5S20 9 17.5 9', 'M14 9.5l2 2'] },
});
