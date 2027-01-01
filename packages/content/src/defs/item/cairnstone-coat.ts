import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.cairnstone-coat',
  name: 'Cairnstone Coat',
  description:
    'Flat grave stones sewn into a canvas coat. Nothing gets through it, and you go nowhere fast.',
  note: 'Hits hurt far less, but you are slow and soon out of breath.',
  rarity: 'EPIC',
  category: 'ARMOR',
  tier: 'FORGED',
  stackSize: 1,
  weight: 6,
  usableBy: 'PLAYER',
  equipSlot: 'BODY',
  stats: { ARMOR: 6 },
  modifiers: [
    { stat: 'MOVE_SPEED', op: 'MULTIPLY', value: 0.88 },
    { stat: 'STAMINA_MAX', op: 'ADD', value: -20 },
  ],
  asset: 'models/items/cairnstone-coat',
  icon: {
    paths: ['M8 3 4 6v15h16V6l-4-3-4 3Z', 'M7 10h4v3H7ZM13 10h4v3h-4ZM7 15h4v3H7ZM13 15h4v3h-4Z'],
  },
});
