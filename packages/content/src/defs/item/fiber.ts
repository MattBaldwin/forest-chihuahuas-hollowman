import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.fiber',
  name: 'Fiber',
  description: 'Twisted plant fibre for cord, bindings and bandages.',
  rarity: 'NORMAL',
  category: 'RESOURCE',
  stackSize: 40,
  weight: 0.1,
  usableBy: 'PLAYER',
  asset: 'models/items/fiber',
  icon: {
    paths: [
      'M12 21V13',
      'M9.5 21c.2-2.8 1-5.4 2.5-8-2-2.5-4.5-6-6.5-9',
      'M14.5 21c-.2-2.8-1-5.4-2.5-8 2-2.5 4.5-6 6.5-9',
      'M12 13c-.4-3.5-.3-6.5 0-10',
      'M8.6 13.5h6.8',
      'M8.6 11.5h6.8',
    ],
  },
});
