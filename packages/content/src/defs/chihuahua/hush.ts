import ChihuahuaType from '../../types/chihuahua';

/** A huge-eared scout that hears the Hollowman before he moves. */
export default ChihuahuaType.define({
  id: 'chihuahua.hush',
  name: 'Hush',
  rarity: 'EPIC',
  role: 'SCOUT',
  description:
    'Its ears are enormous even for its kind. It hears the Hollowman breathe and warns you before he moves.',
  baseStats: {
    health: 55,
    damage: 9,
    attackSpeed: 1.6,
    moveSpeed: 8.5,
    armor: 1,
    senseRadius: 30,
  },
  passive: {
    name: 'Soft Steps',
    description: 'Its owner moves faster and quieter.',
    modifiers: [
      {
        stat: 'MOVE_SPEED',
        op: 'MULTIPLY',
        value: 1.07,
      },
      {
        stat: 'STAMINA_MAX',
        op: 'ADD',
        value: 10,
      },
    ],
  },
  ability: 'ability.listen',
  campJob: 'camp-job.cache-guard',
  craftingUnlocks: ['recipe.silent-boots', 'recipe.ear-charm'],
  equipmentSlots: 2,
  spawn: [
    {
      zone: 'zone.bone-orchard',
      weight: 2,
      phases: ['NIGHT'],
    },
    {
      zone: 'zone.hollowheart',
      weight: 2,
      phases: ['DUSK', 'NIGHT'],
    },
    {
      zone: 'zone.hollowheart',
      weight: 1,
      conditions: ['NEW_MOON'],
    },
  ],
  recruitment: [
    {
      kind: 'TRIAL',
      challenge: 'ENDURE_DARK',
      durationSeconds: 90,
    },
    {
      kind: 'PURIFY',
    },
  ],
  dialogue: {
    greeting: ['SHH.', 'YOU ARE LOUD. TOO LOUD.'],
    recruited: ['I HEAR FOR YOU NOW.', 'WALK WHERE I WALK.'],
    idle: ['SHH. LISTEN.', 'BRANCH SNAPPED. FAR. FINE.'],
    danger: ['HE BREATHES. CLOSE.', 'DO NOT MOVE. DO NOT MOVE.'],
    farewell: ['I WILL HEAR YOU GO.', 'QUIET NOW. FOREVER QUIET.'],
    combat: ['NOW. WHILE IT CANNOT HEAR.'],
    hurt: ['RINGING. CANNOT HEAR.'],
    dusk: ['THE TREES ARE WHISPERING.'],
  },
  model: 'models/chihuahuas/hush',
  coat: { tint: '#ffd08c', size: 0.92 },
});
