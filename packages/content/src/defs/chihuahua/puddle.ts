import ChihuahuaType from '../../types/chihuahua';

/** A stream-runner scout, always wet, always ahead. */
export default ChihuahuaType.define({
  id: 'chihuahua.puddle',
  name: 'Puddle',
  rarity: 'NORMAL',
  role: 'SCOUT',
  description:
    'Always soaked, always ahead. It knows every crossing in the near woods and which logs hold.',
  baseStats: {
    health: 40,
    damage: 5,
    attackSpeed: 1.6,
    moveSpeed: 8,
    armor: 0,
    senseRadius: 18,
  },
  passive: {
    name: 'Light Feet',
    description: 'Its owner moves a little faster.',
    modifiers: [
      {
        stat: 'MOVE_SPEED',
        op: 'MULTIPLY',
        value: 1.04,
      },
    ],
  },
  ability: 'ability.scent-trail',
  campJob: 'camp-job.forage',
  craftingUnlocks: ['recipe.wading-boots'],
  equipmentSlots: 1,
  spawn: [
    {
      zone: 'zone.campground-edge',
      weight: 2,
    },
    {
      zone: 'zone.whispering-pines',
      weight: 3,
    },
  ],
  recruitment: [
    {
      kind: 'TRIAL',
      challenge: 'FOLLOW',
    },
    {
      kind: 'OFFERING',
      items: [
        {
          item: 'item.marshmallow',
          count: 2,
        },
      ],
    },
  ],
  dialogue: {
    greeting: ['CAN YOU KEEP UP?', 'COLD WATER. FAST FEET.'],
    recruited: ['THIS WAY. ALWAYS THIS WAY.', 'I KNOW THE CROSSINGS.'],
    idle: ['LOG HOLDS. THAT ONE DOES NOT.', 'WATER AHEAD.', 'SMELL THAT? NO? FINE.'],
    danger: ['SOMETHING IN THE WATER.', 'TURN BACK. NOW.'],
    farewell: ['I WILL RUN THE STREAMS FOR YOU.', 'GO DRY. GO SAFE.'],
    combat: ['NIP AND RUN!'],
    dusk: ['HOME BEFORE DARK. HURRY.'],
  },
  model: 'models/chihuahuas/puddle',
  coat: { tint: '#9c9088', size: 0.94 },
});
