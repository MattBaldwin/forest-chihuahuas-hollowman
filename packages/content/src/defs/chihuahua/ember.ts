import ChihuahuaType from '../../types/chihuahua';

/** A fire-eyed warden that carries coals in its coat. */
export default ChihuahuaType.define({
  id: 'chihuahua.ember',
  name: 'Ember',
  rarity: 'UNCOMMON',
  role: 'WARDEN',
  description:
    'Its coat smoulders at the edges and never catches. The Hollowed back away from its breath.',
  baseStats: {
    health: 55,
    damage: 8,
    attackSpeed: 1.4,
    moveSpeed: 6.5,
    armor: 2,
    senseRadius: 14,
  },
  passive: {
    name: 'Warm Coat',
    description: "Its owner's light lasts longer and reaches further.",
    modifiers: [
      {
        stat: 'LIGHT_RADIUS',
        op: 'ADD',
        value: 1.5,
      },
      {
        stat: 'LIGHT_DURATION',
        op: 'MULTIPLY',
        value: 1.1,
      },
    ],
  },
  ability: 'ability.ember-burst',
  campJob: 'camp-job.fire-tender',
  craftingUnlocks: ['recipe.ember-torch'],
  equipmentSlots: 1,
  spawn: [
    {
      zone: 'zone.whispering-pines',
      weight: 2,
      phases: ['DUSK', 'NIGHT'],
    },
    {
      zone: 'zone.drowned-hollow',
      weight: 3,
    },
  ],
  recruitment: [
    {
      kind: 'OFFERING',
      items: [
        {
          item: 'item.marshmallow',
          count: 2,
        },
        {
          item: 'item.torch',
          count: 1,
        },
      ],
    },
    {
      kind: 'TRIAL',
      challenge: 'DEFEND',
      durationSeconds: 45,
    },
  ],
  dialogue: {
    greeting: ['YOU CARRY COLD. DROP IT.', 'CLOSER. I WILL NOT BURN YOU.'],
    recruited: ['I BURN FOR YOU NOW.', 'WHERE WE GO, LIGHT GOES.'],
    idle: ['SMELL THE SMOKE? HOME.', 'COALS STILL HOT.'],
    danger: ['IT CANNOT CROSS MY LIGHT.', 'STAY IN THE LIGHT.'],
    farewell: ['THE FIRE KNOWS YOUR NAME.', 'GO. CARRY THE WARM.'],
    combat: ['BURN!', 'BACK INTO THE DARK!'],
    hurt: ['COALS DIMMING.'],
    dusk: ['FUEL. NOW. BEFORE DARK.'],
  },
  model: 'models/chihuahuas/ember',
  coat: { tint: '#ff9466', size: 0.98 },
});
