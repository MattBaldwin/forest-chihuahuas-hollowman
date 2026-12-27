/**
 * Combat as clients see it (#39, ADR 0031). The sim decides every outcome (bible Non-Negotiable
 * #3); clients send buttons (`INPUT_BUTTON.ATTACK_LIGHT`, `ATTACK_HEAVY`, `BLOCK`, `DODGE`) and
 * draw what snapshots and events say.
 *
 * Extending: append values to these lists; never rename, remove or reorder one in parallel mode.
 * The snapshot carries `COMBAT_ACTIONS` and `COMBAT_PHASES` by index, so a reorder is a wire
 * change (`PROTOCOL_VERSION`).
 */

/** Kinds of damage (bible → Combat: light and fire are weapons). */
export const DAMAGE_TYPES = ['PHYSICAL', 'FIRE', 'LIGHT'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

/** Where a hit landed on the target's body, for presentation (blood, hit reactions). */
export const HIT_LOCATIONS = ['HEAD', 'TORSO', 'LEGS'] as const;
export type HitLocation = (typeof HIT_LOCATIONS)[number];

/** The two melee attacks. */
export const ATTACK_KINDS = ['LIGHT', 'HEAVY'] as const;
export type AttackKind = (typeof ATTACK_KINDS)[number];

/** What a combatant is doing. `NONE`: free to move and act. */
export const COMBAT_ACTIONS = [
  'NONE',
  'LIGHT_ATTACK',
  'HEAVY_ATTACK',
  'BLOCK',
  'DODGE',
  /** Cannot act or move: parried, guard broken, or hit by a heavy blow. */
  'STAGGER',
  /** Health reached zero. What follows (downed, revive, death) belongs to #42. */
  'DEFEATED',
] as const;
export type CombatAction = (typeof COMBAT_ACTIONS)[number];

/** The part of an attack in progress; `NONE` for every other action. */
export const COMBAT_PHASES = ['NONE', 'WINDUP', 'ACTIVE', 'RECOVERY'] as const;
export type CombatPhase = (typeof COMBAT_PHASES)[number];

/** A combatant's state in the snapshot (`EntityState.combat`). */
export interface CombatState {
  health: number;
  healthMax: number;
  action: CombatAction;
  phase: CombatPhase;
  /** Its hit capsule (m), when it is not a player's size (#310): what a swing is drawn at. */
  body?: { radius: number; height: number };
}
