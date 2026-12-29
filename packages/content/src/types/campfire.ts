import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { ref } from '../schema/refs';

/** One camp tier's fire (#52). Tiers arrive with #53; today the camp is always tier 1. */
export const CampfireTier = z.object({
  tier: z.number().int().min(1).max(6),
  /** The light's radius with fuel to spare, metres. */
  fullRadius: z.number().positive().max(60),
  /** Most fuel the fire holds, in seconds of burning at rate 1. */
  fuelMax: z.number().positive().max(36_000),
  /** Fuel burnt each second while lit (bible, tier 1: "Fuel burns fast"). */
  burnPerSecond: z.number().positive().max(100),
});
export type CampfireTier = z.infer<typeof CampfireTier>;

/**
 * The camp fire (#52; bible: "the Hollowman and his minions cannot enter firelight. The light radius
 * is driven by the fire's fuel and tier"). One definition; the sim builds the fire from it. Every
 * number is agent's choice for the balance pass.
 */
const CampfireType = defineContentType(
  'campfire',
  z.object({
    /** Its light (#32): the sim attaches this and moves its radius with the fuel. */
    light: ref('light'),
    tiers: z.array(CampfireTier).min(1),
    /** Fuel it starts a new game with, as a share of its tier's `fuelMax`. */
    startShare: z.number().min(0).max(1).default(0.5),
    /**
     * How the radius follows the fuel: full down to `fullAtShare` of `fuelMax`, then shrinking
     * smoothly (smoothstep) to `emberShare` of the full radius as the last fuel burns.
     */
    fullAtShare: z.number().positive().max(1).default(0.5),
    emberShare: z.number().min(0).max(1).default(0.3),
    /** Fastest the radius grows after feeding, metres a second (it never jumps). */
    growPerSecond: z.number().positive().max(60).default(2),
    /**
     * The safe zone is where the fire's own light reaches this level (the sim's light falloff):
     * it ends inside the light's edge, where the firelight is still plain to see.
     */
    safeLevel: z.number().positive().max(1).default(0.3),
    /**
     * Once it goes out, those it kept away close in and circle, but nobody strikes for this long,
     * seconds: time to snatch up wood or run (#394)...
     */
    breathSeconds: z.number().min(0).max(120).default(0),
    /** ...and for this long after that only one at a time does. */
    aloneSeconds: z.number().min(0).max(300).default(0),
    /** While its embers glow, this long after it burnt out, fuel alone lights it again, seconds. */
    embersSeconds: z.number().min(0).max(600).default(0),
    /** How near the fire's edge (its stones) a player must be to feed or light it, metres. */
    reach: z.number().positive().max(10).default(2),
    /** Radius of the fire itself (its stone ring), metres: reach is measured from here. */
    ringRadius: z.number().positive().max(5).default(0.9),
    /** While it burns, its state goes out to every client this often, seconds. */
    syncEverySeconds: z.number().positive().max(10).default(1),
  }),
);
export default CampfireType;
export type CampfireDef = ContentOf<typeof CampfireType>;
