import ChihuahuaType from '../../types/chihuahua';

/** Legendary. The mother of the packs, who can call the taken home. */
export default ChihuahuaType.define({
  id: 'chihuahua.old-mother-yip',
  name: 'Old Mother Yip',
  rarity: 'LEGENDARY',
  role: 'KEEPER',
  description:
    'Every pack in the forest is her family. Her yip carries for miles, mends what is broken and calls the taken home.',
  baseStats: {
    health: 110,
    damage: 8,
    attackSpeed: 1.2,
    moveSpeed: 7,
    armor: 5,
    senseRadius: 28,
  },
  passive: {
    name: "Mother's Watch",
    description: 'Its owner keeps their wind, their footing and their light.',
    modifiers: [
      {
        stat: 'STAMINA_MAX',
        op: 'ADD',
        value: 25,
      },
      {
        stat: 'MOVE_SPEED',
        op: 'MULTIPLY',
        value: 1.04,
      },
      {
        stat: 'LIGHT_DURATION',
        op: 'MULTIPLY',
        value: 1.2,
      },
    ],
  },
  ability: 'ability.mother-call',
  campJob: 'camp-job.mender',
  craftingUnlocks: ['recipe.purifying-salve', 'recipe.hearth-charm'],
  equipmentSlots: 3,
  spawn: [
    {
      zone: 'zone.hollowheart',
      weight: 1,
      phases: ['NIGHT'],
      conditions: ['NEW_MOON'],
    },
    {
      zone: 'zone.hollowheart',
      weight: 1,
      phases: ['DAWN'],
    },
  ],
  recruitment: [
    {
      kind: 'OFFERING',
      items: [
        {
          item: 'item.marshmallow',
          count: 6,
        },
        {
          item: 'item.lucky-acorn',
          count: 1,
        },
      ],
    },
    {
      kind: 'PURIFY',
    },
  ],
  dialogue: {
    greeting: ['THERE YOU ARE, LITTLE ONE.', 'YOU BROUGHT MY PACK HOME.'],
    recruited: ['I WILL WALK YOU OUT.', 'MOTHER IS HERE.'],
    idle: ['EAT SOMETHING.', 'MY PACK IS EVERYWHERE.'],
    danger: ['HE TOOK MY PUPS. NOT YOU.', 'ALL OF YOU. TO ME.'],
    farewell: ['GO HOME, LITTLE ONE.', 'I WILL WATCH YOU LEAVE.'],
    combat: ['NOT MY PACK!'],
    hurt: ['MOTHER IS FINE. GO.'],
    dusk: ['EVERYONE HOME. COUNT HEADS.'],
  },
  model: 'models/chihuahuas/old-mother-yip',
  coat: { tint: '#d8c8b4', size: 1.08 },
});
