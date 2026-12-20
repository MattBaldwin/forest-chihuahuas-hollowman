import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.work-gloves',
  name: 'Work Gloves',
  description: 'Stiff leather gloves from the groundskeeper\u2019s shed.',
  rarity: 'NORMAL',
  category: 'ARMOR',
  tier: 'IMPROVISED',
  stackSize: 1,
  weight: 0.2,
  usableBy: 'PLAYER',
  equipSlot: 'HANDS',
  stats: { ARMOR: 1 },
  asset: 'models/items/work-gloves',
});
