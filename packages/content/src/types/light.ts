import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';

/** Longest reach a light may declare, in metres (a sanity bound for typos, not a design limit). */
export const MAX_LIGHT_RADIUS = 60;

/**
 * How a light burns down (#32). `capacity` is in fuel units (a battery's charge, a torch's
 * seconds of pitch, a lantern's oil); `drainPerSecond` is spent while the light is on. Items that
 * `RESTORE` the `LIGHT_CHARGE` resource refill it. A light without `fuel` never runs out.
 */
export const LightFuel = z.strictObject({
  capacity: z.number().positive().max(100_000),
  drainPerSecond: z.number().nonnegative().max(1_000),
});
export type LightFuel = z.infer<typeof LightFuel>;

/**
 * When a light counts as running low (#380): lit, with no more than `secondsLeft` of fuel left at
 * its drain. Players see it falter (the beam dims and flickers) before it dies; its power to light
 * and to answer creatures is unchanged. Only a light with `fuel` can run low.
 */
export const LightLow = z.strictObject({
  secondsLeft: z.number().positive().max(3_600),
});
export type LightLow = z.infer<typeof LightLow>;

/**
 * A kind of light (#32): a flashlight, a torch, a lantern, the campfire. The sim's `LightSource`
 * component copies these numbers when a light is attached, so every light is data: a new one is a
 * new file here, never a branch in a system. Rules read them through `lightLevelAt` / `isInLight`.
 */
const LightType = defineContentType(
  'light',
  z.object({
    name: z.string().min(1),
    /** Distance at which the light fades to nothing, in metres. */
    radius: z.number().positive().max(MAX_LIGHT_RADIUS),
    /** Light level at the source (1 = fully lit; above 1 stays lit further out). */
    intensity: z.number().positive().max(4),
    /** Full width of the beam in degrees; 360 lights all around (torch, lantern, fire). */
    coneDegrees: z.number().positive().max(360),
    /** Height of the source above its entity's origin, in metres (a hand, a lantern hook). */
    height: z.number().min(0).max(10),
    /** Whether its holder can switch it on and off (a flashlight can; a torch burns until out). */
    toggleable: z.boolean(),
    /** Whether it is lit when attached. */
    startsOn: z.boolean(),
    /**
     * Whether it starts switched off when attached in full daylight, whatever `startsOn` says
     * (#397 blind review: a flashlight lit at the start of a day). Omitted: as `startsOn`.
     */
    offInDaylight: z.boolean().optional(),
    fuel: LightFuel.optional(),
    low: LightLow.optional(),
  }),
);
export default LightType;
export type LightDef = ContentOf<typeof LightType>;
