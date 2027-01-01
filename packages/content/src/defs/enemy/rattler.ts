import EnemyType from '../../types/enemy';

/**
 * Rattlers (#49; bible → Minions: "twisted toys in shrieking packs"; a nod to the prequel's "you
 * can still hear his toys rattling"). Small, quick and weak alone, they come in packs. The first
 * to give chase shrieks, which sets off every Rattler nearby and frightens the players who hear
 * it (the Dread hook). They swarm, closing in from every side. Their hearing is sharp, so a noise
 * lure (#41) draws them from far off. A wide swing (a club's or a two-hander's sweep) breaks them
 * twice as fast. Like every minion they keep out of firelight. You hear them rattling before you
 * see them (the client's emitter).
 *
 * Every number is agent's choice for the balance pass.
 */
export default EnemyType.define({
  id: 'enemy.rattler',
  name: 'Rattler',
  model: 'models/enemies/rattler',
  healthMax: 18,
  stats: { DAMAGE: 4, REACH: 0.6 },
  moveset: 'moveset.small-claws',
  // Knee-high: a jointed doll on all fours.
  // Light: a blow that ends a chain or stands alone (the roundhouse) sends it flying (#486).
  body: { radius: 0.25, height: 0.7, weight: 0.2 },
  xpTier: 1,
  goreProfile: 'gore-profile.splinter',
  walkSpeed: 1.8,
  runSpeed: 5.2,
  areaWeakness: { minArcDegrees: 80, multiplier: 2 },
  // A minion of the Hollowman: no firelight (#52).
  fearsFire: true,
  ai: {
    temperament: 'HUNTER',
    patrolRadius: 8,
    leashRadius: 50,
    heavyAttackShare: 0.1,
    attackCooldownMs: 450,
    alertRadius: 10,
    swarm: { spread: 1.4 },
    shriek: { radius: 25, noiseRadius: 20, cooldownSeconds: 12, dread: 0.15 },
    // One who steps out of the firelight near them is run at (#486, #482's rush).
    rushOutOfLight: 20,
  },
  perception: {
    sightRange: 18,
    sightHalfAngleDegrees: 80,
    // Sharp ears: a lure or a sprint carries three times as far to them.
    hearing: 3,
    memorySeconds: 10,
  },
  // Out of firelight (and a torch's, a lantern's); a flashlight's beam only makes it flinch aside
  // for a moment, and a pack splits round it (#486).
  light: { kind: 'AVOID', threshold: 0.25, beams: { flinchMs: 500, againMs: 4000 } },
});
