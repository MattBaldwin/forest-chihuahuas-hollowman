import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.drowned-mans-waders',
  name: "Drowned Man's Waders",
  description:
    'Still damp inside, whatever you do. Heavy going, but you never seem to tire in them.',
  note: 'Slower on your feet, but you can run and dodge for far longer.',
  rarity: 'RARE',
  category: 'ARMOR',
  tier: 'FORGED',
  stackSize: 1,
  weight: 2.2,
  usableBy: 'PLAYER',
  equipSlot: 'FEET',
  stats: { ARMOR: 2 },
  modifiers: [
    { stat: 'MOVE_SPEED', op: 'MULTIPLY', value: 0.9 },
    { stat: 'STAMINA_MAX', op: 'ADD', value: 35 },
  ],
  asset: 'models/items/drowned-mans-waders',
  icon: { paths: ['M8 3h8v9l3 4v4H5v-4l3-4Z', 'M8 7h8', 'M5 17h14'] },
});
