import ItemType from '../../types/item';

export default ItemType.define({
  id: 'item.heartwood-sliver',
  name: 'Heartwood Sliver',
  description: "A splinter of the thing's own chest. It wants you to keep moving.",
  note: 'Your armor counts for nothing.',
  rarity: 'LEGENDARY',
  category: 'TRINKET',
  tier: 'RELIC',
  stackSize: 1,
  weight: 0.05,
  usableBy: 'PLAYER',
  equipSlot: 'TRINKET',
  // Fast and long-winded; every hit lands in full (armor is multiplied to nothing, floored at 0).
  modifiers: [
    { stat: 'MOVE_SPEED', op: 'MULTIPLY', value: 1.2 },
    { stat: 'STAMINA_MAX', op: 'ADD', value: 40 },
    { stat: 'ARMOR', op: 'MULTIPLY', value: 0 },
  ],
  asset: 'models/items/heartwood-sliver',
  icon: { paths: ['M12 2 15 9 12 22 9 9Z', 'M12 6v10', 'M10 11l2 1 2-1'] },
});
