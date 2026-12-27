import ChihuahuaType from '../../types/chihuahua';

/** Returning type. The everyday guardian of the campground edge. */
export default ChihuahuaType.define({
  id: 'chihuahua.standard',
  name: 'Standard',
  rarity: 'NORMAL',
  role: 'GUARDIAN',
  description:
    'Tan, wire-tough and older than the trees it guards. It plants itself between you and the dark and does not move.',
  baseStats: {
    health: 60,
    damage: 6,
    attackSpeed: 1.4,
    moveSpeed: 6.5,
    armor: 2,
    senseRadius: 14,
  },
  passive: {
    name: 'Hold the Line',
    description: 'Its owner takes a little less damage.',
    modifiers: [
      {
        stat: 'ARMOR',
        op: 'ADD',
        value: 2,
      },
    ],
  },
  ability: 'ability.bork',
  campJob: 'camp-job.watch',
  craftingUnlocks: ['recipe.bone-collar'],
  equipmentSlots: 1,
  spawn: [
    {
      zone: 'zone.campground-edge',
      weight: 3,
    },
    {
      zone: 'zone.whispering-pines',
      weight: 2,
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
      ],
    },
    {
      kind: 'TRIAL',
      challenge: 'DEFEND',
      durationSeconds: 30,
    },
  ],
  dialogue: {
    greeting: ['WHO WALKS HERE?', 'YOU SMELL OF SMOKE. GOOD.'],
    recruited: ['I GUARD YOU NOW.', 'STAY CLOSE. STAY WARM.'],
    idle: ['STILL HERE.', 'EARS UP. ALWAYS.', 'THE FIRE IS THAT WAY.'],
    danger: ['THE HOLLOW ONE WALKS TONIGHT.', 'BEHIND ME. NOW.'],
    farewell: ['THE FOREST IS MINE TO KEEP.', 'GO. I STAY.'],
    combat: ['BORK!', 'NOT ONE STEP CLOSER.'],
    hurt: ['STILL STANDING.'],
    dusk: ['STAY IN THE LIGHT.'],
  },
  model: 'models/chihuahua',
  look: {
    coat: { base: '#a87c45', light: '#e6d6b4', dark: '#21170f', skin: '#a8786a' },
    eyes: '#ff8f1a',
  },
});
