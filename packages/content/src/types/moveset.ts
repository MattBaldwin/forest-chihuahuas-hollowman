import { DAMAGE_TYPES, TICK_MS } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';

/*
 * Movesets: how a melee weapon (or a bare fist) attacks (#39, bible → Combat). A main-hand item
 * points at one with `moveset`; the sim's combat config names the moveset used unarmed, or with a
 * main-hand item that has none. The weapon's own numbers (DAMAGE, REACH, ATTACK_SPEED) stay item
 * stats, so equipment modifiers apply to them; a moveset says how those numbers are delivered.
 *
 * Timings are milliseconds at the item's own ATTACK_SPEED. The sim turns them into whole ticks
 * (50 ms each), scaled by how far the wearer's ATTACK_SPEED is from the item's.
 */

export const DamageType = z.enum(DAMAGE_TYPES);

/** One attack (light or heavy). */
export const AttackMove = z.object({
  /** Wind-up before the strike can land. */
  windupMs: z.number().int().min(0).max(3000),
  /** How long the strike can land (at least one tick): hit detection runs on each of these ticks. */
  activeMs: z.number().int().min(TICK_MS).max(2000),
  /** Recovery after the strike, before the attacker can act again. */
  recoveryMs: z.number().int().min(0).max(3000),
  /** Multiplies the wielder's DAMAGE stat. */
  damageMultiplier: z.number().positive().max(10),
  /** Stamina spent to start the attack. The attack needs at least this much. */
  staminaCost: z.number().min(0).max(200),
  /** Horizontal sweep of the strike across the active ticks, degrees (0: a straight thrust). */
  arcDegrees: z.number().min(0).max(270),
  /** A target hit without blocking cannot act for this long (0: no stagger). */
  hitStaggerMs: z.number().int().min(0).max(3000).default(0),
  /**
   * How far a fighter the AI moves may go forward in one such attack, metres (#369, 0: it stands
   * its ground): it runs on into the wind-up and steps through the strike after a target that moves
   * away. Players steer themselves, so it does nothing for them.
   */
  lungeMax: z.number().min(0).max(3).default(0),
  /** How far ahead that fighter reckons where its target will be, ms (#369), at the most. */
  leadMaxMs: z.number().int().min(0).max(1000).default(0),
  /**
   * How fast that fighter may turn during the wind-up, degrees per second (#369), if slower than
   * its own `attackTurnRateDegrees`: what lets a step aside beat a lunge.
   */
  turnMaxDegrees: z.number().min(0).max(1440).optional(),
});
export type AttackMove = z.infer<typeof AttackMove>;

const MovesetType = defineContentType(
  'moveset',
  z.object({
    /** The kind of damage every hit deals. */
    damageType: DamageType.default('PHYSICAL'),
    /** Radius of the striking part (fist, club head, blade), metres. */
    hitRadius: z.number().positive().max(1),
    light: AttackMove,
    heavy: AttackMove,
  }),
);
export default MovesetType;
export type MovesetDef = ContentOf<typeof MovesetType>;
