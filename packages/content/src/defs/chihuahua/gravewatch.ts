import ChihuahuaType from '../../types/chihuahua';

/** A guardian of the dead that will not let the Hollowed take more. */
export default ChihuahuaType.define({
  id: 'chihuahua.gravewatch',
  name: 'Gravewatch',
  rarity: 'EPIC',
  role: 'GUARDIAN',
  description:
    'Found among the bone cairns, ash-grey and unmoving. It has guarded graves for a hundred winters and will guard you.',
  baseStats: {
    health: 100,
    damage: 8,
    attackSpeed: 1.1,
    moveSpeed: 6,
    armor: 6,
    senseRadius: 16,
  },
  passive: {
    name: 'Cairn Skin',
    description: 'Its owner takes much less damage.',
    modifiers: [
      {
        stat: 'ARMOR',
        op: 'ADD',
        value: 5,
      },
      {
        stat: 'STAMINA_MAX',
        op: 'ADD',
        value: 10,
      },
    ],
  },
  ability: 'ability.grave-stand',
  campJob: 'camp-job.stone-keeper',
  craftingUnlocks: ['recipe.cairn-shield', 'recipe.grave-harness'],
  equipmentSlots: 3,
  spawn: [
    {
      zone: 'zone.bone-orchard',
      weight: 3,
    },
    {
      zone: 'zone.hollowheart',
      weight: 1,
      phases: ['DAY', 'DUSK'],
    },
  ],
  recruitment: [
    {
      kind: 'TRIAL',
      challenge: 'DEFEND',
      durationSeconds: 90,
    },
    {
      kind: 'OFFERING',
      items: [
        {
          item: 'item.marshmallow',
          count: 4,
        },
        {
          item: 'item.bone',
          count: 3,
        },
      ],
    },
  ],
  dialogue: {
    greeting: ['THE DEAD SLEEP HERE. QUIET.', 'YOU ARE NOT HOLLOW. YET.'],
    recruited: ['NO MORE GRAVES. NOT YOURS.', 'I WATCH. ALWAYS.'],
    idle: ['STONES REMEMBER.', 'KEEP WALKING. DO NOT DIG.'],
    danger: ['THE HOLLOWED. MANY.', 'NONE PASS ME.'],
    farewell: ['I GO BACK TO MY STONES.', 'LIVE LONG. VISIT NEVER.'],
    combat: ['BACK TO THE GROUND!', 'NONE PASS!'],
    hurt: ['STONE DOES NOT BLEED.'],
    dusk: ['THEY RISE SOON. READY.'],
  },
  model: 'models/chihuahuas/gravewatch',
  coat: { tint: '#6e6a70', size: 1.12 },
});
