import ChihuahuaType from '../../types/chihuahua';

/** A warden whose eyes burn bright enough to read by. */
export default ChihuahuaType.define({
  id: 'chihuahua.lantern',
  name: 'Lantern',
  rarity: 'RARE',
  role: 'WARDEN',
  description:
    'Its eyes burn like a lantern turned high. Minions that stray into its stare stagger back blinded.',
  baseStats: {
    health: 60,
    damage: 7,
    attackSpeed: 1.3,
    moveSpeed: 6.5,
    armor: 2,
    senseRadius: 18,
  },
  passive: {
    name: 'Steady Glow',
    description: "Its owner's light reaches much further.",
    modifiers: [
      {
        stat: 'LIGHT_RADIUS',
        op: 'ADD',
        value: 2.5,
      },
    ],
  },
  ability: 'ability.lantern-glare',
  campJob: 'camp-job.watch',
  craftingUnlocks: ['recipe.lantern-oil', 'recipe.hooded-lantern'],
  equipmentSlots: 2,
  spawn: [
    {
      zone: 'zone.drowned-hollow',
      weight: 3,
      phases: ['DUSK', 'NIGHT'],
    },
    {
      zone: 'zone.bone-orchard',
      weight: 2,
      phases: ['NIGHT'],
    },
  ],
  recruitment: [
    {
      kind: 'TRIAL',
      challenge: 'ENDURE_DARK',
      durationSeconds: 60,
    },
    {
      kind: 'OFFERING',
      items: [
        {
          item: 'item.marshmallow',
          count: 3,
        },
        {
          item: 'item.flashlight-battery',
          count: 2,
        },
      ],
    },
  ],
  dialogue: {
    greeting: ['YOU WANDERED FAR. TOO FAR.', 'LOOK AT ME. NOT THE DARK.'],
    recruited: ['FOLLOW MY EYES.', 'I LIGHT. YOU WALK.'],
    idle: ['DARK AHEAD. I HAVE IT.', 'KEEP YOUR BEAM LOW.'],
    danger: ['EYES IN THE TREES. COLD ONES.', 'LOOK AWAY FROM HIS EYES.'],
    farewell: ['I WILL SHINE AT THE EDGE.', 'WALK INTO THE MORNING.'],
    combat: ['LOOK AT ME, THING!'],
    hurt: ['GLOW FADING.'],
    dusk: ['MY TURN. LIGHTS UP.'],
  },
  model: 'models/chihuahuas/lantern',
  coat: { tint: '#ffc870', size: 1.0 },
});
