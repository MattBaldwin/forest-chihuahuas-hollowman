import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { ref } from '../schema/refs';

/**
 * How Mark carries over, pays, and comes to camp at night (#51). One definition. Every number is
 * agent's choice for the balance pass.
 */
const MarkRulesType = defineContentType(
  'mark-rules',
  z.object({
    /** Share of each player's Mark kept after a night survived (bible: whole after a team wipe). */
    keepAfterDawn: z.number().min(0).max(1).default(0.25),
    /**
     * Night XP and rarer loot outside firelight scale with a player's own Mark:
     * `1 + perMark × mark`, never past `maxMultiplier`.
     */
    multiplier: z
      .object({
        perMark: z.number().min(0).max(1).default(0.02),
        maxMultiplier: z.number().min(1).max(10).default(2),
      })
      .prefault({}),
    /** The night's wave, from the room's total Mark. */
    waves: z
      .object({
        /** Enemies a point of Mark brings, for one player. */
        perMark: z.number().min(0).max(10).default(0.5),
        /**
         * How the wave grows with the room: the total's share is scaled by `players^(exponent − 1)`,
         * so four players each as marked as one bring `4^exponent` times that one's wave, not 4×.
         */
        playerExponent: z.number().min(0).max(1).default(0.5),
        /** This many come even to a room without any Mark, from the camp's own tables (#394). */
        atLeast: z.number().int().min(0).max(24).default(0),
        /**
         * In place of `atLeast`, night by night (#482): the first entry on night one, the next on
         * night two, the last on every night after. Absent: `atLeast` every night.
         */
        atLeastByNight: z.array(z.number().int().min(0).max(24)).min(1).max(30).optional(),
        /** This many more join the wave half-way through each night (#482). */
        halfNightExtra: z.number().int().min(0).max(24).default(0),
        /**
         * One of the wave killed is replaced later on in the night (#482), so the night does not go
         * quiet once the first are down. It comes from the dark like the rest: out of everyone's
         * sight, beyond every light, heard (its steps) before it is seen. Absent: none replaced.
         */
        replace: z
          .object({
            /** Seconds from a death to its replacement setting out, at least and at most. */
            afterSeconds: z.tuple([z.number().min(0).max(600), z.number().min(0).max(600)]),
            /** On the first night only, this many seconds more after each replacement: it breathes. */
            firstNightSlower: z.number().min(0).max(300).default(0),
            /** None is replaced once this few seconds are left before dawn. */
            notInLastSeconds: z.number().min(0).max(600).default(40),
            /** At most the night's wave (its ladder count) times this are replaced in a night. */
            mostTimes: z.number().min(0).max(20).default(4),
          })
          .optional(),
        /**
         * A pack (#486): a kind that comes several at once, as its own beat between the wave's
         * attacks, never while the wave is at its full count. Used only where a game asks for it
         * (the sim's `nightWavePacks`). Absent: none.
         */
        packs: z
          .object({
            /** The kinds a pack may be of, by weight, and how many come together. */
            kinds: z
              .array(
                z.object({
                  enemy: ref('enemy'),
                  weight: z.number().positive().default(1),
                  size: z
                    .object({
                      min: z.number().int().min(1).max(12),
                      max: z.number().int().min(1).max(12),
                    })
                    .refine((s) => s.max >= s.min, 'size.max must be at least size.min'),
                  /**
                   * The first nights it comes smaller (#486): through night `throughNight`, this
                   * size instead.
                   */
                  early: z
                    .object({
                      throughNight: z.number().int().min(1).max(99),
                      size: z
                        .object({
                          min: z.number().int().min(1).max(12),
                          max: z.number().int().min(1).max(12),
                        })
                        .refine((s) => s.max >= s.min, 'size.max must be at least size.min'),
                    })
                    .optional(),
                }),
              )
              .min(1),
            /** None on nights before this one (1: the first). */
            fromNight: z.number().int().min(1).max(99).default(2),
            /** None sets out sooner than this into the night, seconds. */
            firstAfterSeconds: z.number().min(0).max(1200).default(60),
            /** From one pack gone (down, or away) to the next setting out, seconds, at least and at most. */
            gapSeconds: z
              .tuple([z.number().min(0).max(1200), z.number().min(0).max(1200)])
              .default([90, 150]),
            /** Those of a pack still about after this long turn and go, seconds. */
            staySeconds: z.number().positive().max(1200).default(75),
          })
          .optional(),
        /** Most enemies a wave may hold in all. */
        maxTotal: z.number().int().min(0).max(200).default(24),
        /** Most of a wave alive at once (sized for a phone); the rest queue. */
        liveCap: z.number().int().min(1).max(40).default(8),
        /** One spawn at most this often, seconds. */
        spawnEverySeconds: z.number().positive().max(60).default(4),
        /** Share of a wave drawn from the kinds the players angered; the rest from those zones' tables. */
        angeredShare: z.number().min(0).max(1).default(0.7),
        /**
         * Spawn distance from camp's centre, metres: beyond the fire's light, and reaching past
         * the players' view range (60 m), so that a camp watched all round still has dark ground
         * to come from.
         */
        minFromCamp: z.number().positive().max(200).default(26),
        maxFromCamp: z.number().positive().max(300).default(80),
        /**
         * At dawn the survivors walk this far from camp's centre, metres, and vanish once no one
         * sees them: past the players' view range, so they leave the way they came.
         */
        leaveDistance: z.number().positive().max(400).default(100),
        /** Never within this of a player outside camp, metres. */
        fairDistance: z.number().min(0).max(100).default(18),
        /** A player this close to camp's centre is in camp, metres. */
        campRadius: z.number().positive().max(100).default(14),
        /** Light from sources a spawn point must be under ("beyond every light"). */
        maxLight: z.number().min(0).max(1).default(0.02),
      })
      .prefault({}),
  }),
);
export default MarkRulesType;
export type MarkRulesDef = ContentOf<typeof MarkRulesType>;
