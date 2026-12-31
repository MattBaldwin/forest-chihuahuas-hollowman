import ChihuahuaType from '../../types/chihuahua';

/** Returning type. White-muzzled and remembering everything. */
export default ChihuahuaType.define({
  id: 'chihuahua.elder',
  name: 'Elder',
  rarity: 'RARE',
  role: 'KEEPER',
  description:
    'White-muzzled and slow to rise. It remembers the forest before the Hollowman and keeps the old words that steady the frightened.',
  baseStats: {
    health: 60,
    damage: 6,
    attackSpeed: 1.1,
    moveSpeed: 5.5,
    armor: 2,
    senseRadius: 20,
  },
  passive: {
    name: 'Old Calm',
    description: 'Its owner keeps their wind and their light longer.',
    modifiers: [
      {
        stat: 'STAMINA_MAX',
        op: 'ADD',
        value: 15,
      },
      {
        stat: 'LIGHT_DURATION',
        op: 'MULTIPLY',
        value: 1.1,
      },
    ],
  },
  ability: 'ability.old-words',
  campJob: 'camp-job.mender',
  craftingUnlocks: ['recipe.ward-charm', 'recipe.bone-ward'],
  equipmentSlots: 2,
  spawn: [
    {
      zone: 'zone.drowned-hollow',
      weight: 2,
    },
    {
      zone: 'zone.bone-orchard',
      weight: 2,
      phases: ['DAWN', 'DAY'],
    },
  ],
  recruitment: [
    {
      kind: 'OFFERING',
      items: [
        {
          item: 'item.marshmallow',
          count: 3,
        },
        {
          item: 'item.lucky-acorn',
          count: 1,
        },
      ],
    },
  ],
  dialogue: {
    greeting: ['I KNEW YOU WOULD COME.', 'SIT. LISTEN. THEN GO.'],
    recruited: ['ONE MORE WALK. FOR YOU.', 'I REMEMBER THE WAY.'],
    idle: ['THESE TREES WERE YOUNG ONCE.', 'THE PALE BOY WATCHES. LET HIM.'],
    danger: ['HE IS OLDER THAN FEAR. STILL.', 'DO NOT ANSWER THE VOICE.'],
    farewell: ['I REMEMBER YOU. ALWAYS.', 'THE FOREST BREATHES AGAIN.'],
    hurt: ['OLD BONES. STRONG BONES.'],
    dusk: ['THE LONG DARK. BE BRAVE.'],
  },
  model: 'models/chihuahuas/elder',
  coat: { tint: '#d6cfc8', size: 0.96 },
});
