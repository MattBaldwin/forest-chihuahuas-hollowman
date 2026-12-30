import ChihuahuaType from '../../types/chihuahua';

/** A small keeper of small flames. Its tail-tip glows like a candle. */
export default ChihuahuaType.define({
  id: 'chihuahua.wick',
  name: 'Wick',
  rarity: 'NORMAL',
  role: 'WARDEN',
  description:
    'The pale tip of its tail glows like a candle flame. It hates the dark more than it fears it.',
  baseStats: {
    health: 45,
    damage: 5,
    attackSpeed: 1.3,
    moveSpeed: 6.5,
    armor: 1,
    senseRadius: 14,
  },
  passive: {
    name: 'Little Flame',
    description: "Its owner's light reaches a little further.",
    modifiers: [
      {
        stat: 'LIGHT_RADIUS',
        op: 'ADD',
        value: 1,
      },
    ],
  },
  ability: 'ability.wick-flare',
  campJob: 'camp-job.fire-tender',
  craftingUnlocks: ['recipe.tallow-candle'],
  equipmentSlots: 1,
  spawn: [
    {
      zone: 'zone.campground-edge',
      weight: 2,
      phases: ['DUSK', 'NIGHT', 'DAWN'],
    },
    {
      zone: 'zone.whispering-pines',
      weight: 1,
      phases: ['DUSK', 'NIGHT'],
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
          item: 'item.wood',
          count: 2,
        },
      ],
    },
  ],
  dialogue: {
    greeting: ['YOU HAVE FIRE? SHOW ME.', 'DARK IS RUDE. I AM NOT.'],
    recruited: ['I KEEP THE SMALL FLAME.', 'WE GLOW TOGETHER.'],
    idle: ['FEED THE FIRE.', 'MORE WOOD. ALWAYS MORE WOOD.'],
    danger: ['IT HATES MY LIGHT. GOOD.', 'LIGHT UP. EVERYTHING UP.'],
    farewell: ['KEEP A FLAME FOR ME.', 'I WILL LIGHT THE EDGE.'],
    hurt: ['FLAME LOW. NOT OUT.'],
    dusk: ['LIGHT THE FIRE. NOW.'],
  },
  model: 'models/chihuahuas/wick',
  coat: { tint: '#ffb478', size: 0.94 },
});
