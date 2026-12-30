import ChihuahuaType from '../../types/chihuahua';

/** A quiet healer that smells of wet stone and green things. */
export default ChihuahuaType.define({
  id: 'chihuahua.moss',
  name: 'Moss',
  rarity: 'NORMAL',
  role: 'KEEPER',
  description: 'Green-flecked fur and a nose for roots that close wounds. It stays near the hurt.',
  baseStats: {
    health: 50,
    damage: 4,
    attackSpeed: 1.2,
    moveSpeed: 6,
    armor: 1,
    senseRadius: 13,
  },
  passive: {
    name: 'Green Breath',
    description: 'Its owner tires more slowly.',
    modifiers: [
      {
        stat: 'STAMINA_MAX',
        op: 'ADD',
        value: 10,
      },
    ],
  },
  ability: 'ability.moss-poultice',
  campJob: 'camp-job.forage',
  craftingUnlocks: ['recipe.moss-bandage'],
  equipmentSlots: 1,
  spawn: [
    {
      zone: 'zone.campground-edge',
      weight: 3,
    },
    {
      zone: 'zone.whispering-pines',
      weight: 2,
      conditions: ['RAIN'],
    },
  ],
  recruitment: [
    {
      kind: 'OFFERING',
      items: [
        {
          item: 'item.marshmallow',
          count: 1,
        },
        {
          item: 'item.fiber',
          count: 2,
        },
      ],
    },
  ],
  dialogue: {
    greeting: ['YOU ARE BLEEDING. SIT.', 'SLOW. I AM NOT AFRAID.'],
    recruited: ['I MEND. YOU WALK.', 'I WILL KEEP YOU WHOLE.'],
    idle: ['ROOTS HERE. GOOD ROOTS.', 'BREATHE. SLOWER.'],
    danger: ['COLD COMING. STAY TOGETHER.', 'DO NOT RUN ALONE.'],
    farewell: ['THE GREEN COMES BACK NOW.', 'GO WHOLE.'],
    hurt: ['I CAN MEND THIS. LATER.'],
    dusk: ['GATHER CLOSE. NIGHT IS LONG.'],
  },
  model: 'models/chihuahuas/moss',
  coat: { tint: '#b4ae86', size: 0.98 },
});
