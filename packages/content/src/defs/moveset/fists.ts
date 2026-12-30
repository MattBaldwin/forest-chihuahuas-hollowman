import MovesetType from '../../types/moveset';

/**
 * A player's bare fists (#310): quick and cheap, and weak: a Hollowed takes about one and a half
 * times as many blows as with a stick. Creatures without a weapon strike with `moveset.unarmed`.
 */
export default MovesetType.define({
  id: 'moveset.fists',
  damageType: 'PHYSICAL',
  hitRadius: 0.25,
  // A straight right, a hook, and one from below that ends the chain. The left holds the light.
  light: {
    windupMs: 100,
    activeMs: 100,
    recoveryMs: 200,
    damageMultiplier: 1.75,
    staminaCost: 7,
    // One step in to whoever is just out of reach. More, in so short a wind-up, is a leap.
    stepIn: 0.6,
    stepAlone: 0.1,
    arcDegrees: 30,
    motion: 'straight',
    chainAfterMs: 100,
    blockAfterMs: 100,
  },
  chain: [
    {
      windupMs: 200,
      activeMs: 100,
      recoveryMs: 250,
      damageMultiplier: 1.75,
      staminaCost: 7,
      stepIn: 0.4,
      stepAlone: 0.1,
      arcDegrees: 30,
      sweep: 'RIGHT_TO_LEFT',
      motion: 'hook',
      chainAfterMs: 100,
      blockAfterMs: 100,
    },
    {
      windupMs: 250,
      activeMs: 100,
      recoveryMs: 350,
      damageMultiplier: 2.5,
      staminaCost: 7,
      stepIn: 0.4,
      stepAlone: 0.1,
      arcDegrees: 20,
      hitStaggerMs: 250,
      motion: 'uppercut',
      chainAfterMs: 200,
      blockAfterMs: 150,
    },
  ],
  heavy: {
    windupMs: 400,
    activeMs: 100,
    recoveryMs: 350,
    damageMultiplier: 2.2,
    staminaCost: 18,
    arcDegrees: 20,
    hitStaggerMs: 250,
    motion: 'overhand',
  },
});
