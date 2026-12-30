import ChihuahuaType from '../../types/chihuahua';

/** A storm-runner whose bark lands like thunder. */
export default ChihuahuaType.define({
  id: 'chihuahua.thunder',
  name: 'Thunder',
  rarity: 'EPIC',
  role: 'STRIKER',
  description:
    'It arrives with the storm. When it barks the air cracks and anything close is knocked flat.',
  baseStats: {
    health: 70,
    damage: 15,
    attackSpeed: 1.5,
    moveSpeed: 8,
    armor: 2,
    senseRadius: 18,
  },
  passive: {
    name: 'Storm Blood',
    description: 'Its owner hits much harder, with longer reach.',
    modifiers: [
      {
        stat: 'DAMAGE',
        op: 'MULTIPLY',
        value: 1.12,
      },
      {
        stat: 'REACH',
        op: 'ADD',
        value: 0.1,
      },
    ],
  },
  ability: 'ability.thunder-bork',
  campJob: 'camp-job.patrol',
  craftingUnlocks: ['recipe.storm-collar', 'recipe.lightning-maul'],
  equipmentSlots: 2,
  spawn: [
    {
      zone: 'zone.bone-orchard',
      weight: 2,
      conditions: ['RAIN'],
    },
    {
      zone: 'zone.bone-orchard',
      weight: 2,
      conditions: ['WIND'],
    },
    {
      zone: 'zone.hollowheart',
      weight: 2,
      conditions: ['RAIN'],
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
    greeting: ['HEAR THAT? THAT IS ME.', 'STAND IN THE RAIN. PROVE IT.'],
    recruited: ['THE STORM WALKS WITH YOU.', 'WHEN I BARK, DUCK.'],
    idle: ['SKY IS HEAVY.', 'SMELL THE RAIN COMING.'],
    danger: ['GROUND IS SHAKING. NOT ME.', 'COVER YOUR EARS.'],
    farewell: ['LISTEN FOR ME IN STORMS.', 'GO. THE SKY IS CLEAR.'],
    combat: ['BOOOORK!', 'DOWN!'],
    hurt: ['STILL RUMBLING.'],
    dusk: ['STORM AT NIGHT. GOOD.'],
  },
  model: 'models/chihuahuas/thunder',
  coat: { tint: '#5c4c44', size: 1.08 },
});
