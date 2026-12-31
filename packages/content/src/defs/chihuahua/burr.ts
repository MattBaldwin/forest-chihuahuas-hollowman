import ChihuahuaType from '../../types/chihuahua';

/** A burr-matted guardian that would rather be bitten than let you be. */
export default ChihuahuaType.define({
  id: 'chihuahua.burr',
  name: 'Burr',
  rarity: 'UNCOMMON',
  role: 'GUARDIAN',
  description: 'Its coat is matted with burrs and thorns. Whatever bites it regrets it.',
  baseStats: {
    health: 75,
    damage: 6,
    attackSpeed: 1.2,
    moveSpeed: 6,
    armor: 4,
    senseRadius: 12,
  },
  passive: {
    name: 'Thorn Skin',
    description: 'Its owner takes less damage.',
    modifiers: [
      {
        stat: 'ARMOR',
        op: 'ADD',
        value: 3,
      },
    ],
  },
  ability: 'ability.thornhide',
  campJob: 'camp-job.stone-keeper',
  craftingUnlocks: ['recipe.burr-harness'],
  equipmentSlots: 1,
  spawn: [
    {
      zone: 'zone.whispering-pines',
      weight: 2,
    },
    {
      zone: 'zone.drowned-hollow',
      weight: 3,
    },
  ],
  recruitment: [
    {
      kind: 'TRIAL',
      challenge: 'DUEL',
    },
    {
      kind: 'OFFERING',
      items: [
        {
          item: 'item.marshmallow',
          count: 2,
        },
        {
          item: 'item.bone',
          count: 1,
        },
      ],
    },
  ],
  dialogue: {
    greeting: ['DO NOT PET. THORNS.', 'BITE ME. I DARE YOU.'],
    recruited: ['LET THEM BITE ME. NOT YOU.', 'I STAND IN FRONT.'],
    idle: ['ITCHY.', 'STONES ARE COUNTED.'],
    danger: ['GET BEHIND THE THORNS.', 'IT COMES. I STAY.'],
    farewell: ['NO HUG. THORNS. GO.', 'I KEEP THE STONES NOW.'],
    combat: ['BITE THE THORNS, THEN.', 'HOLD!'],
    hurt: ['THORNS HOLD.'],
    dusk: ['COUNT THE STONES.'],
  },
  model: 'models/chihuahuas/burr',
  coat: { tint: '#b98a62', size: 1.04 },
});
