import ChihuahuaType from '../../types/chihuahua';

/** Returning type. A bristle-crested biter that charges first and asks never. */
export default ChihuahuaType.define({
  id: 'chihuahua.mohawk',
  name: 'Mohawk',
  rarity: 'NORMAL',
  role: 'STRIKER',
  description: 'A crest of bristling hair down its spine and no patience at all. It bites first.',
  baseStats: {
    health: 45,
    damage: 11,
    attackSpeed: 1.8,
    moveSpeed: 7.5,
    armor: 0,
    senseRadius: 12,
  },
  passive: {
    name: 'Bristle',
    description: 'Its owner hits a little harder.',
    modifiers: [
      {
        stat: 'DAMAGE',
        op: 'MULTIPLY',
        value: 1.08,
      },
    ],
  },
  ability: 'ability.mohawk-charge',
  campJob: 'camp-job.patrol',
  craftingUnlocks: ['recipe.spiked-collar'],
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
      challenge: 'DUEL',
    },
  ],
  dialogue: {
    greeting: ['YOU. FIGHT ME.', 'HAIR UP. TEETH OUT.'],
    recruited: ['FINE. YOU HIT HARD ENOUGH.', 'POINT ME AT IT.'],
    idle: ['BORED. FIND SOMETHING.', 'I COULD BITE A TREE.'],
    danger: ['FINALLY.', 'LET IT COME.'],
    farewell: ['YOU FOUGHT GOOD. GO.', 'NO SAD FACE. GO.'],
    combat: ['BITE IT! BITE IT!', 'MINE!'],
    hurt: ['THAT ONE STUNG.'],
    dusk: ['NIGHT. GOOD. MORE TO BITE.'],
  },
  model: 'models/chihuahuas/mohawk',
  coat: { tint: '#8a5a3c', size: 1.06 },
});
