import EnemyType from '../../types/enemy';

/**
 * The Hollowed (#46; bible → Minions: "shamble, then sprint"): former campers, emptied out. The
 * lowest tier and the most common. Unaware, one shambles slower than a person walks; the moment it
 * notices someone it sprints, and calls the others nearby, who sprint too: a pack turning all at
 * once is the scare. Its sprint beats a player's walk but not their sprint, so running works while
 * stamina lasts. A flashlight in the face stops it for a moment (bible → "Light and fire are
 * weapons"). Full gore, dismemberment included (art direction: once-human minions).
 *
 * Every number is agent's choice for the balance pass.
 */
export default EnemyType.define({
  id: 'enemy.hollowed',
  name: 'Hollowed',
  model: 'models/enemies/hollowed',
  // Playable build 1 only (#393, combat lane): a beginner standing still wins.
  healthMax: 35,
  stats: { DAMAGE: 8 },
  moveset: 'moveset.claws',
  xpTier: 1,
  goreProfile: 'gore-profile.flesh',
  walkSpeed: 1.0,
  runSpeed: 5.6,
  // Thrown back it has to get going again: it was on them in one picture, as if on a spring.
  runUpMs: 400,
  // It screams as it rushes someone (#482). A stand-in, the jump-scare stinger, until its own scream.
  sounds: { rush: 'sound.stinger' },
  // A minion of the Hollowman: no firelight (#52).
  fearsFire: true,
  ai: {
    temperament: 'HUNTER',
    patrolRadius: 8,
    leashRadius: 40,
    // Out of the light, it comes at once (#482): from anywhere at the fire's edge.
    rushOutOfLight: 25,
    rushBlow: 'HEAVY',
    heavyAttackShare: 0.15,
    attackCooldownMs: 900,
    alertRadius: 14,
  },
  perception: {
    sightRange: 22,
    sightHalfAngleDegrees: 70,
    awarenessRise: 2,
  },
  light: { kind: 'STUNNED_BY', threshold: 0.5, stunMs: 1500, cooldownMs: 4000 },
});
