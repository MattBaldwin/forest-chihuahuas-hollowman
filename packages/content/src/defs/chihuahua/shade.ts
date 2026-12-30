import ChihuahuaType from '../../types/chihuahua';

/** A dusk-coated scout that sees what hides. */
export default ChihuahuaType.define({
  id: 'chihuahua.shade',
  name: 'Shade',
  rarity: 'UNCOMMON',
  role: 'SCOUT',
  description:
    'Charcoal-coated and silent. Only its eyes show in the dark, and they see the trees that are not trees.',
  baseStats: {
    health: 45,
    damage: 7,
    attackSpeed: 1.6,
    moveSpeed: 8,
    armor: 0,
    senseRadius: 22,
  },
  passive: {
    name: 'Dark Eyes',
    description: 'Its owner moves faster in the dark and throws further.',
    modifiers: [
      {
        stat: 'MOVE_SPEED',
        op: 'MULTIPLY',
        value: 1.03,
      },
      {
        stat: 'THROW_RANGE',
        op: 'ADD',
        value: 2,
      },
    ],
  },
  ability: 'ability.shade-sight',
  campJob: 'camp-job.cache-guard',
  craftingUnlocks: ['recipe.dark-cloak'],
  equipmentSlots: 2,
  spawn: [
    {
      zone: 'zone.whispering-pines',
      weight: 2,
      phases: ['DUSK', 'NIGHT'],
    },
    {
      zone: 'zone.drowned-hollow',
      weight: 2,
      phases: ['DUSK', 'NIGHT'],
    },
    {
      zone: 'zone.drowned-hollow',
      weight: 2,
      conditions: ['FOG'],
    },
  ],
  recruitment: [
    {
      kind: 'TRIAL',
      challenge: 'FOLLOW',
    },
    {
      kind: 'TRIAL',
      challenge: 'ENDURE_DARK',
      durationSeconds: 40,
    },
  ],
  dialogue: {
    greeting: ['YOU DID NOT SEE ME. GOOD.', 'QUIET. THEY LISTEN.'],
    recruited: ['I AM YOUR EYES IN THE DARK.', 'WALK SOFT.'],
    idle: ['THAT TREE MOVED.', 'COUNT THE TREES. AGAIN.'],
    danger: ['BARK SKIN. LEFT. DO NOT LOOK AWAY.', 'IT IS WATCHING YOU.'],
    farewell: ['I WILL WATCH THE EDGE.', 'GO WHERE IT IS BRIGHT.'],
    combat: ['FROM BEHIND. NOW.'],
    dusk: ['MY HOUR. STAY CLOSE.'],
  },
  model: 'models/chihuahuas/shade',
  coat: { tint: '#4a4442', size: 0.96 },
});
