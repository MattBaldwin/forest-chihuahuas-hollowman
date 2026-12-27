import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { ref } from '../schema/refs';

/**
 * What happens to the gear and items of a player who bleeds out (owner decision on #42: "You can
 * go back for it"): `DROPPED` leaves them in one pack where they fell; `LOST` removes them.
 */
export const DEATH_LOSSES = ['DROPPED', 'LOST'] as const;
export type DeathLoss = (typeof DEATH_LOSSES)[number];

/**
 * Downed, revive, death and respawn rules (bible → Downed and death; #42). One per game: the sim
 * reads the only one. Every number is tunable without touching code. How slowly a downed player
 * crawls is a movement rule the client also predicts, so it lives in the sim's combat config.
 */
const DeathRulesType = defineContentType(
  'death-rules',
  z.object({
    /** Seconds a downed player has for a teammate to reach them. */
    bleedOutSeconds: z.number().positive().max(600),
    /** Seconds before a downed player respawns when nobody can revive them (single player). */
    aloneBleedOutSeconds: z.number().positive().max(600),
    /**
     * Seconds between every connected player being down and the wipe (the run on to dawn), so the
     * fall reads on screen first. Called off if anyone is up again by then.
     */
    wipeSeconds: z.number().nonnegative().max(60).default(3),
    /** Seconds each blow on a downed player takes off their bleed-out. */
    hitSeconds: z.number().nonnegative().max(600),
    /** Seconds a teammate holds Interact to revive. */
    reviveSeconds: z.number().positive().max(60),
    /** Health a revived player gets back, as a share of their maximum. */
    reviveHealthShare: z.number().gt(0).max(1),
    /** Health a respawned player starts with, as a share of their maximum. */
    respawnHealthShare: z.number().gt(0).max(1).default(1),
    /**
     * Seconds after a respawn in which enemies let the player be, unless the player strikes one
     * first: time to see where they are and pick up a stick (#394).
     */
    peaceSeconds: z.number().nonnegative().max(600).default(0),
    /**
     * Whether those who put a player down go away, if nobody else is standing for them to go for:
     * else they wait where the player wakes (#394). One that belongs to a place goes back to it.
     */
    winnersLeave: z.boolean().default(false),
    /** What becomes of a bled-out player's equipped gear and carried items. */
    loss: z.enum(DEATH_LOSSES).default('DROPPED'),
    /**
     * Whether a pack opens to teammates at the first dawn after it fell (before that, and always
     * when false, only its owner can take it).
     */
    shareAtDawn: z.boolean().default(true),
    /**
     * Items a respawned player gets. A pack never holds what the kit gives back, so taking the
     * pack back cannot double them.
     */
    respawnKit: z
      .array(z.object({ item: ref('item'), count: z.number().int().positive() }))
      .default([]),
  }),
  { check: checkDeathRules },
);
export default DeathRulesType;
export type DeathRulesDef = ContentOf<typeof DeathRulesType>;

/** One set of death rules per game (the sim reads the only one). */
export function checkDeathRules(defs: readonly { id: string }[]): RuleViolation[] {
  return defs.length === 1
    ? []
    : [{ message: `Need exactly one death-rules definition, found ${defs.length}` }];
}
