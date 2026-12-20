import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.lucky-acorn',
  name: 'Lucky Acorn',
  description: 'Rubbed smooth by a nervous thumb. You breathe easier holding it.',
  rarity: 'UNCOMMON',
  category: 'TRINKET',
  tier: 'IMPROVISED',
  stackSize: 1,
  weight: 0.01,
  usableBy: 'PLAYER',
  equipSlot: 'TRINKET',
  modifiers: [{ stat: 'STAMINA_MAX', op: 'ADD', value: 10 }],
  asset: 'models/items/lucky-acorn',
});
