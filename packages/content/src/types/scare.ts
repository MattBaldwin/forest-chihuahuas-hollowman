import { PHASES } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { ref } from '../schema/refs';

/**
 * A staged scare (#491): a real enemy put where a player will come on it, waiting, that bursts out
 * and runs at them. Not a picture thrown at the screen (that is #78): what frightens can hurt, and
 * is a normal enemy once it bursts. New scares need only a definition like this.
 *
 * How it waits:
 * - `IN_THE_OPEN`: it stands off the way ahead, back to the player, out of their view when put there.
 * - `BEHIND_COVER`: it waits behind a real tree trunk beside the way, hidden from the player.
 */
export const SCARE_WAITS = ['IN_THE_OPEN', 'BEHIND_COVER'] as const;
export type ScareWait = (typeof SCARE_WAITS)[number];

const range = (most: number, least = 0) =>
  z
    .tuple([z.number().min(least).max(most), z.number().min(least).max(most)])
    .refine(([a, b]) => a <= b, { message: 'The first of a range is not above the second' });

const ScareType = defineContentType(
  'scare',
  z.object({
    /** The enemy it is: an ordinary one, with its ordinary health, damage and loot. */
    enemy: ref('enemy'),
    waits: z.enum(SCARE_WAITS),
    /** The phases it may come in. */
    phases: z.array(z.enum(PHASES)).min(1),
    /** How far ahead of the player it is put, metres; below 0, behind them ("Behind you"). */
    ahead: range(80, -80),
    /** How far to the side of the way ahead, metres (not read with `spread`). */
    aside: range(30).default([0, 0]),
    /**
     * Placed round the player instead (#505): `ahead` is then its distance, and it stands within
     * this many degrees either side of where they look. For a place with little room, so that a
     * spot can be found from wherever they are.
     */
    spread: z.number().min(0).max(180).optional(),
    /** It bursts once the player it waits for is this close, metres… */
    within: z.number().min(5).max(40),
    /** …or once light falls on it (a flashlight, #375), when set. */
    whenLit: z.boolean().default(false),
    /**
     * The beat between it turning to them and running, ms: a head turns, a moment of silence.
     * The sim lengthens it whenever it must for fairness (at least 1.2 s by day and 1.0 s at night
     * from the moment it can be seen to its first possible blow).
     */
    beatMs: z.number().int().min(0).max(3000).default(0),
    /**
     * It may set off only while it is in its player's picture (#505: a blow from outside the
     * picture is unfair, not frightening): within `halfAngle` degrees either side of where they
     * look, with a clear line, for `holdMs` without a break. Until then it waits, however close they
     * come or however long it has been seen; once it has set off it runs, even if they look away.
     */
    picture: z
      .object({
        halfAngle: z.number().positive().max(90),
        holdMs: z.number().int().min(0).max(3000).default(300),
      })
      .optional(),
    /**
     * Its first blow lands no sooner than this after the first warning (seen or heard), ms, when
     * longer than the day's or night's rule (#505: one that comes from behind is heard first).
     */
    fairMs: z.number().int().min(0).max(5000).optional(),
    /** Only as the first of its enemy a new game shows, and then never again in it. */
    firstOnly: z.boolean().default(false),
    /** How often it is picked against the others that could come now. */
    weight: z.number().positive().max(100).default(1),
  }),
);
export default ScareType;
export type ScareDef = ContentOf<typeof ScareType>;
