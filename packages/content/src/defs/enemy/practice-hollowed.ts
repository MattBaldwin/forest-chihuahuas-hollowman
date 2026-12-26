import EnemyType from '../../types/enemy';

/**
 * A plain test enemy for the AI framework (#44): a hollowed walker with an unarmed swing, no
 * light response, nothing special. It is in no spawn table: tests, the sparring ground and the
 * playable slice (#308) place it on purpose until the real creatures arrive (#46–#50). Drawn as
 * the hollowed stand-in until it has a model.
 */
export default EnemyType.define({
  id: 'enemy.practice-hollowed',
  name: 'Practice Hollowed',
  model: 'models/enemies/practice-hollowed',
  healthMax: 60,
  stats: { DAMAGE: 6 },
  moveset: 'moveset.claws',
  xpTier: 1,
  ai: {
    patrolRadius: 6,
    leashRadius: 30,
    attackCooldownMs: 250,
    turnRateDegrees: 300,
    attackTurnRateDegrees: 120,
  },
  perception: {},
  light: { kind: 'NONE' },
});
