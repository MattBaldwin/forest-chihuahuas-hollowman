import { DAMAGE_TYPES, TICK_MS } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { Strikes } from '../schema/blows';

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

/** The way a strike sweeps, from the attacker's own point of view. */
export const SWEEPS = ['LEFT_TO_RIGHT', 'RIGHT_TO_LEFT'] as const;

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
  /**
   * How near the target's body that fighter steps, metres from its own centre (#369), if nearer than
   * it starts the blow from: short arms have to come closer than their reach to be seen to touch.
   */
  lungeTo: z.number().positive().max(3).optional(),
  /** How far ahead that fighter reckons where its target will be, ms (#369), at the most. */
  leadMaxMs: z.number().int().min(0).max(1000).default(0),
  /**
   * How fast that fighter may turn during the wind-up, degrees per second (#369), if slower than
   * its own `attackTurnRateDegrees`: what lets a step aside beat a lunge.
   */
  turnMaxDegrees: z.number().min(0).max(1440).optional(),
  /** A target hit gives this much ground, metres (0: none). A block takes most of it. */
  knockback: z.number().min(0).max(5).default(0),
  /**
   * How far the attacker may step in towards its target during the wind-up, metres (#310, 0: it
   * stands its ground). The step stops short of the target, at bodies and walls, and before a drop or deep
   * water.
   */
  stepIn: z.number().min(0).max(1.5).default(0),
  /**
   * How far it steps with nobody in reach, metres (#310, 0: it stands its ground): enough to look
   * like a blow, short enough that a missed tap does not carry the player off. Never past `stepIn`.
   */
  stepAlone: z.number().min(0).max(0.5).default(0),
  /**
   * How much less than the weapon's whole reach this strike covers, metres (#310): for a swing
   * whose arm does not straighten, so that no hit lands that would be drawn short.
   */
  reachLess: z.number().min(0).max(1).default(0),
  /**
   * Which way the strike crosses the attacker's front (#310). The client draws the weapon on this
   * same path, so what is seen is what hits.
   */
  sweep: z.enum(SWEEPS).default('LEFT_TO_RIGHT'),
  /**
   * A flat swing at head height (#333). It is aimed at the target as it stands, so it passes over
   * one who crouches; an attacker tall enough to strike down at a standing target still hits.
   */
  flat: z.boolean().default(false),
  /** The swing a client plays (`CAPTURED` in the client), by name. Absent: its default for the kind. */
  motion: z
    .string()
    .regex(/^[a-z][a-z0-9-]*$/)
    .optional(),
  /**
   * When this move's recovery may be cut short, in ms after the strike ends (#310): by the next
   * attack (also: a tap any time during the swing is kept until then), by a dodge, by a block, by
   * walking off (no earlier than `chainAfterMs`, or walking would speed up attacks).
   * Absent: the next attack, a block and walking wait for the whole recovery; a dodge may cut in at once.
   */
  chainAfterMs: z.number().int().min(0).max(3000).optional(),
  dodgeAfterMs: z.number().int().min(0).max(3000).optional(),
  blockAfterMs: z.number().int().min(0).max(3000).optional(),
  moveAfterMs: z.number().int().min(0).max(3000).optional(),
});
export type AttackMove = z.infer<typeof AttackMove>;

const MovesetType = defineContentType(
  'moveset',
  z.object({
    /** The kind of damage every hit deals. */
    damageType: DamageType.default('PHYSICAL'),
    /**
     * What strikes, for how its blows sound (#487). Absent: whoever has no weapon strikes with what
     * they have (`combat-feedback`'s `unarmed`).
     */
    strikes: Strikes.optional(),
    /** Radius of the striking part (fist, club head, blade), metres. */
    hitRadius: z.number().positive().max(1),
    /**
     * Whether such a blow can take a part off whoever it kills or maims (#310); how, the struck
     * creature's gore profile says. Not a bare hand's: that takes an edge, claws or weight.
     */
    severs: z.boolean().default(true),
    light: AttackMove,
    heavy: AttackMove,
    /**
     * The light attacks that follow `light` when the player keeps attacking (#310): `light`, then
     * these in order, then round again. Empty: `light` every time.
     */
    chain: z.array(AttackMove).max(7).default([]),
  }),
);
export default MovesetType;
export type MovesetDef = ContentOf<typeof MovesetType>;

/**
 * The move a moveset makes: its heavy, or swing `step` of its light chain (0: `light`). A step
 * past the end of the chain is the first swing, so a weapon swapped mid-chain starts it over.
 */
export function movesetMove(def: MovesetDef, kind: 'LIGHT' | 'HEAVY', step = 0): AttackMove {
  return kind === 'HEAVY' ? def.heavy : (def.chain[step - 1] ?? def.light);
}
