import EnemyType from '../../types/enemy';

/**
 * Snot Meat (#50; bible → Minions, Lore #15): the Hollowman's greasy thief. He moves only when no
 * player is looking at him, so he is only ever seen standing still, a little closer than before.
 * He comes for the camp's cache, not for the campers: fuel first, then marshmallows, then any
 * stored loot. He takes one thing a visit and slithers off to the darkest place he can find, and
 * is gone with it. Catch him (walk into him, or hit him) and he drops it and runs. Like every
 * minion he keeps out of firelight, so a well-fed fire guards the cache (bible → Campfire rule).
 *
 * Every number is agent's choice for the balance pass.
 */
export default EnemyType.define({
  id: 'enemy.snot-meat',
  name: 'Snot Meat',
  model: 'models/enemies/snot-meat',
  healthMax: 40,
  stats: { DAMAGE: 4 },
  // Squat and wide: a sack of grease on short legs.
  body: { radius: 0.4, height: 1.25 },
  xpTier: 2,
  goreProfile: 'gore-profile.flesh',
  walkSpeed: 1.3,
  runSpeed: 4.4,
  // A minion of the Hollowman: no firelight (#52).
  fearsFire: true,
  ai: {
    // He keeps his distance from people: the cache is what he is after.
    temperament: 'WARY',
    patrolRadius: 6,
    leashRadius: 60,
    fleeBelowHealth: 0.6,
    movesOnlyWhenUnseen: true,
    thief: {
      prefers: ['item.wood', 'item.stick', 'item.marshmallow'],
      reach: 0.9,
      contactRadius: 0.7,
      escapeDistance: 28,
      raidCooldownSeconds: 25,
      sneakLineSeconds: 10,
      lines: {
        sneak: ['*slithers*', '*squelch*', '*drip*'],
        steal: ['Yoink.', "You weren't looking.", 'Mine now.'],
        caught: ['Gah! Fine, fine.', '*hisses*', 'Wasn’t me.'],
      },
    },
  },
  perception: {
    sightRange: 20,
    sightHalfAngleDegrees: 100,
    memorySeconds: 10,
  },
  // A minion: he cannot enter firelight.
  light: { kind: 'AVOID', threshold: 0.25 },
});
