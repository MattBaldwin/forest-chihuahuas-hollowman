/**
 * Tunable combat numbers (agent's choice, #39; balance may change them). Weapon numbers are not
 * here: they are item stats and movesets in `@fch/content`. These are the rules every combatant
 * shares: block, parry, dodge, stagger, and how acting slows movement.
 */
export interface CombatConfig {
  /** Moveset used with nothing in the main hand, or with a main-hand item that has none. */
  readonly unarmedMoveset: string;
  /** Moveset of a player's empty hands (#310). */
  readonly bareHandsMoveset: string;
  /** A player's maximum health. */
  readonly playerHealthMax: number;

  /** Movement speed multiplier while attacking (wind-up, strike and recovery). */
  readonly attackMoveFactor: number;
  /** Movement speed multiplier while blocking. */
  readonly blockMoveFactor: number;
  /** Movement speed multiplier while downed (#42): a slow crawl. 0 for fighters that never move. */
  readonly downedMoveFactor: number;
  /** Stamina regenerates at this fraction of the normal rate while blocking. */
  readonly blockRegenFactor: number;

  /** Attacks from within this many degrees of the blocker's facing (total) can be blocked. */
  readonly blockArcDegrees: number;
  /** Fraction of the damage a successful block stops. */
  readonly blockDamageReduction: number;
  /** Stamina a block costs per point of incoming damage (before the reduction). */
  readonly blockStaminaPerDamage: number;
  /** A block raised no longer ago than this parries instead (ms). */
  readonly parryWindowMs: number;
  /**
   * After the block button is released, a block raised within this long cannot parry (it still
   * blocks): tapping block cannot keep a parry window open.
   */
  readonly parryRearmMs: number;
  /** How long a parried attacker cannot act (ms). */
  readonly parryStaggerMs: number;
  /** How long a blocker whose stamina ran out (guard broken) cannot act (ms). */
  readonly guardBreakStaggerMs: number;

  /** Dodge length (ms) and speed (m/s); invulnerable from `iframeStartMs` until `iframeEndMs`. */
  readonly dodgeMs: number;
  readonly dodgeSpeed: number;
  readonly dodgeStaminaCost: number;
  readonly dodgeIframeStartMs: number;
  readonly dodgeIframeEndMs: number;
  /** After a dodge the body keeps facing the aim this long, however it moves (ms). */
  readonly dodgeGuardMs: number;
  /** A dodge may cut an attack's recovery short. */
  readonly dodgeCancelsRecovery: boolean;

  /** A press made while busy is remembered this long and acted on when free (ms). */
  readonly inputBufferMs: number;
  /** After a light swing ends, the chain goes on if the next one starts within this long (ms). */
  readonly chainGraceMs: number;

  /** Armour can never reduce a physical hit below this fraction of it. */
  readonly minArmorFraction: number;
  /**
   * Strike origin height, as a fraction of the attacker's hitbox height (about the shoulder). Each
   * strike moves from there to the target's height, within the attacker's body and reach (#330).
   */
  readonly strikeHeightFraction: number;
  /** The same for a flat swing (`AttackMove.flat`, #333): about the head. */
  readonly flatHeightFraction: number;
  /** Hit location bands, as fractions of the target's hitbox height from its feet. */
  readonly headFraction: number;
  readonly legsFraction: number;
}

export const DEFAULT_COMBAT: CombatConfig = {
  unarmedMoveset: 'moveset.unarmed',
  bareHandsMoveset: 'moveset.fists',
  playerHealthMax: 100,

  attackMoveFactor: 0.4,
  blockMoveFactor: 0.5,
  downedMoveFactor: 0.2,
  blockRegenFactor: 0.5,

  blockArcDegrees: 120,
  blockDamageReduction: 0.8,
  blockStaminaPerDamage: 2,
  parryWindowMs: 200,
  parryRearmMs: 400,
  parryStaggerMs: 900,
  guardBreakStaggerMs: 700,

  dodgeMs: 400,
  dodgeGuardMs: 600,
  dodgeSpeed: 7,
  dodgeStaminaCost: 20,
  dodgeIframeStartMs: 50,
  dodgeIframeEndMs: 300,
  dodgeCancelsRecovery: true,

  inputBufferMs: 250,
  chainGraceMs: 300,

  minArmorFraction: 0.25,
  strikeHeightFraction: 0.7,
  flatHeightFraction: 0.9,
  headFraction: 0.8,
  legsFraction: 0.45,
};

/**
 * Floors (and ceilings) for wearer stats that combat and movement consume. Content may multiply a
 * stat by 0 or a negative number (#35 review), so every consumer reads stats through
 * `effectiveStats`, never raw.
 */
export const STAT_LIMITS = {
  DAMAGE: { min: 0, max: 10_000 },
  ATTACK_SPEED: { min: 0.05, max: 20 },
  REACH: { min: 0.3, max: 10 },
  ARMOR: { min: 0, max: 10_000 },
  STAMINA_MAX: { min: 10, max: 10_000 },
  MOVE_SPEED: { min: 0.2, max: 3 },
} as const;

/** Relative attack speed (wearer ÷ weapon) is kept in this range, so timings stay sane. */
export const ATTACK_SPEED_FACTOR_LIMITS = { min: 0.25, max: 4 } as const;
