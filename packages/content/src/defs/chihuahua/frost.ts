import ChihuahuaType from '../../types/chihuahua';

/** A fog-born striker with a bite that numbs. */
export default ChihuahuaType.define({
  id: 'chihuahua.frost',
  name: 'Frost',
  rarity: 'RARE',
  role: 'STRIKER',
  description: 'Rime clings to its whiskers in any season. Its bite numbs, and the numb spreads.',
  baseStats: {
    health: 55,
    damage: 12,
    attackSpeed: 1.6,
    moveSpeed: 7.5,
    armor: 1,
    senseRadius: 15,
  },
  passive: {
    name: 'Cold Teeth',
    description: 'Its owner strikes harder and faster.',
    modifiers: [
      {
        stat: 'DAMAGE',
        op: 'MULTIPLY',
        value: 1.06,
      },
      {
        stat: 'ATTACK_SPEED',
        op: 'MULTIPLY',
        value: 1.05,
      },
    ],
  },
  ability: 'ability.frost-snap',
  campJob: 'camp-job.patrol',
  craftingUnlocks: ['recipe.rime-knife'],
  equipmentSlots: 2,
  spawn: [
    {
      zone: 'zone.drowned-hollow',
      weight: 3,
      conditions: ['FOG'],
    },
    {
      zone: 'zone.bone-orchard',
      weight: 2,
      conditions: ['FOG'],
    },
    {
      zone: 'zone.bone-orchard',
      weight: 1,
      phases: ['NIGHT', 'DAWN'],
    },
  ],
  recruitment: [
    {
      kind: 'TRIAL',
      challenge: 'DUEL',
    },
    {
      kind: 'PURIFY',
    },
  ],
  dialogue: {
    greeting: ['YOU ARE WARM. I AM NOT.', 'FOG IS MINE.'],
    recruited: ['COLD TEETH. FOR YOU.', 'WE BITE TOGETHER.'],
    idle: ['YOUR BREATH SHOWS.', 'STILL. LISTEN TO THE FOG.'],
    danger: ['IT IS IN THE FOG. LOW.', 'DO NOT CHASE. WAIT.'],
    farewell: ['THE THAW. FINALLY.', 'GO WARM.'],
    combat: ['SNAP!', 'FREEZE, THING.'],
    hurt: ['NUMB. GOOD.'],
    dusk: ['FOG RISING. CLOSE NOW.'],
  },
  model: 'models/chihuahuas/frost',
  coat: { tint: '#dfe6f2', size: 1.02 },
});
