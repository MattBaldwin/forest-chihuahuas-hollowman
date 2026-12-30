import ChihuahuaType from '../../types/chihuahua';

/** Legendary. The first of the guardians, whose bark once drove the Hollowman back. */
export default ChihuahuaType.define({
  id: 'chihuahua.the-first-bork',
  name: 'The First Bork',
  rarity: 'LEGENDARY',
  role: 'GUARDIAN',
  description:
    'The first guardian of the forest. Its scarred muzzle is grey and its eyes burn gold. Its bark once drove the Hollowman back into the dark.',
  baseStats: {
    health: 140,
    damage: 18,
    attackSpeed: 1.4,
    moveSpeed: 8,
    armor: 8,
    senseRadius: 25,
  },
  passive: {
    name: 'First Light',
    description: 'Its owner is harder to hurt, hits harder and carries a wider light.',
    modifiers: [
      {
        stat: 'ARMOR',
        op: 'ADD',
        value: 6,
      },
      {
        stat: 'DAMAGE',
        op: 'MULTIPLY',
        value: 1.1,
      },
      {
        stat: 'LIGHT_RADIUS',
        op: 'ADD',
        value: 2,
      },
    ],
  },
  ability: 'ability.first-bork',
  campJob: 'camp-job.watch',
  craftingUnlocks: ['recipe.relic-collar', 'recipe.first-light-charm'],
  equipmentSlots: 3,
  spawn: [
    {
      zone: 'zone.hollowheart',
      weight: 1,
      phases: ['DUSK', 'NIGHT'],
    },
  ],
  recruitment: [
    {
      kind: 'TRIAL',
      challenge: 'DEFEND',
      durationSeconds: 120,
    },
    {
      kind: 'PURIFY',
    },
  ],
  dialogue: {
    greeting: ['I BARKED BEFORE THE TREES.', 'SO. YOU CAME THIS FAR.'],
    recruited: ['ONE MORE BATTLE. THE LAST.', 'I REMEMBER HOW TO WIN.'],
    idle: ["I KNOW HIS NAME. I WON'T SAY IT.", 'THIS PATH. I MADE IT.'],
    danger: ['HE KNOWS MY VOICE. GOOD.', 'BEHIND ME. ALL OF YOU.'],
    farewell: ['I WAS FIRST. I STAY LAST.', 'GO HOME. THE FOREST IS SAFE.'],
    combat: ['BORK!!', 'BACK, HOLLOW ONE!'],
    hurt: ['NOT TODAY.'],
    dusk: ['THE LAST NIGHTS. HOLD.'],
  },
  model: 'models/chihuahuas/the-first-bork',
  coat: { tint: '#fff2d6', size: 1.1 },
});
