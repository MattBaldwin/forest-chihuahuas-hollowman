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
  icon: {
    paths: [
      'M6 10.5h12',
      'M6.5 10.5C6.5 7 9 5.5 12 5.5s5.5 1.5 5.5 5',
      'M7.5 10.5c0 5 2.2 8.5 4.5 9.5 2.3-1 4.5-4.5 4.5-9.5',
      'M12 5.5V3.5',
    ],
  },
});
