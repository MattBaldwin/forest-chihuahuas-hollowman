import { PHASES } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { LocalizableText } from '../schema/primitives';
import { ref } from '../schema/refs';

/**
 * What a player has done, as the guide counts it from the sim's own events to that player. Each
 * names a kind of deed, never a content id: adding a step needs no code, a new kind of deed does
 * (the client counts it).
 * - `CONTAINER_SEARCHED`: searched a container.
 * - `RESOURCES_GATHERED`: gathered from a resource node (once per gather).
 * - `CRAFTED`: finished a craft.
 * - `EQUIPPED`: put something in the main hand.
 * - `FIRE_FED`: fed or relit the camp fire.
 * - `FOE_DEFEATED`: something the player hit last was defeated.
 */
export const GUIDE_DEEDS = [
  'CONTAINER_SEARCHED',
  'RESOURCES_GATHERED',
  'CRAFTED',
  'EQUIPPED',
  'FIRE_FED',
  'FOE_DEFEATED',
] as const;
export type GuideDeed = (typeof GUIDE_DEEDS)[number];

/**
 * When a step is done:
 * - `WALKED`: the player has moved this far from where they started, metres.
 * - `DEED`: the player has done `deed` this many times.
 * - `PHASE`: the game has reached `phase` on day `day` or later.
 * - `HAS` (#397, the owner could not find fiber): the pack holds `count` of `item`, or, with
 *   `recipe`, as many as that recipe takes. It is done only while it holds: a material used up
 *   or put in the hand before the recipe is made brings its step back (once a later step is done
 *   by a deed, it is passed over as any other).
 * - `HOLDING` (#397): something is in the main hand. Done only while it holds, as `HAS`.
 */
export const GuideDone = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('WALKED'), meters: z.number().positive().max(200) }),
  z.strictObject({
    kind: z.literal('DEED'),
    deed: z.enum(GUIDE_DEEDS),
    times: z.number().int().min(1).max(50).default(1),
  }),
  z.strictObject({
    kind: z.literal('HAS'),
    item: ref('item'),
    count: z.number().int().min(1).max(99).default(1),
    recipe: ref('recipe').optional(),
  }),
  z.strictObject({ kind: z.literal('HOLDING') }),
  z.strictObject({
    kind: z.literal('PHASE'),
    phase: z.enum(PHASES),
    day: z.number().int().min(1).max(100).default(1),
  }),
]);
export type GuideDone = z.infer<typeof GuideDone>;

/**
 * A state of the game a step can be about (#393): such a step shows, ahead of the sequence,
 * whenever the state holds, and steps aside when it ends; it is never done.
 * - `FIRE_OUT`: the camp fire is out (it no longer keeps them off).
 * - `FIRE_EMBERS`: its embers still glow, so fuel alone lights it again (#394).
 * - `FIRE_HEALS`: its light heals in this game (an option): only then may a step say so.
 * - `FIRE_LOW`: the camp fire is lit with `FIRE_LOW_SECONDS` of fuel or less left.
 * - `LIGHT_OFF_IN_DARK`: it has just got dark and the player's own light is off (#397: the
 *   flashlight starts off by day). Said once each time it gets dark, until the light goes on.
 * - `OWN_PACK_OUT`: the player's own pack lies where they fell, not yet taken back (#397, the
 *   supervisor's play of 9: the line said to search the crate while YOUR PACK was the marker).
 */
export const GUIDE_STATES = [
  'FIRE_OUT',
  'FIRE_EMBERS',
  'FIRE_HEALS',
  'FIRE_LOW',
  'LIGHT_OFF_IN_DARK',
  'OWN_PACK_OUT',
] as const;
export type GuideState = (typeof GUIDE_STATES)[number];

/**
 * When the fire counts as low (`FIRE_LOW`): this many seconds of fuel left or fewer (#393, the
 * supervisor: a dying fire is the most important thing on the screen). Agent's choice: two
 * minutes, time to fetch wood from the camp's edge.
 */
export const FIRE_LOW_SECONDS = 120;

/**
 * The control a step asks the player to use (#397 rule 5, "one gold thing"): while it shows,
 * that control is the brightest on screen and every other lit control is calm. A kind of
 * control, never a content id.
 * - `STICK`: the move stick. `USE`: the use button. `PACK`: the button that opens the pack.
 * - `LIGHT`: the light. `ATTACK`: the attack button.
 */
export const GUIDE_CONTROLS = ['STICK', 'USE', 'PACK', 'LIGHT', 'ATTACK'] as const;
export type GuideControl = (typeof GUIDE_CONTROLS)[number];

/** A step is skipped when the game has none of the thing it asks for (no containers). */
export const GUIDE_SKIPS = ['NO_CONTAINERS'] as const;
export type GuideSkip = (typeof GUIDE_SKIPS)[number];

/**
 * Where a step points while it shows (#393, the supervisor: "point the way"): a marker with the
 * distance on the nearest resource node that yields `item` (not yet emptied), or on the camp fire.
 */
export const GuidePoint = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('NODE'), item: ref('item') }),
  z.strictObject({ kind: z.literal('CAMPFIRE') }),
  /** The nearest container not yet searched (#393). */
  z.strictObject({ kind: z.literal('CONTAINER') }),
]);
export type GuidePoint = z.infer<typeof GuidePoint>;

/** Longest line a step may show, characters: one short line on an upright phone. */
export const MAX_GUIDE_TEXT = 64;

type GuideStepFields = {
  id: string;
  order: number;
  text: LocalizableText;
  again?: LocalizableText;
  far?: LocalizableText;
  done?: unknown;
  while?: string | readonly string[];
  point?: unknown;
};

/** In a step's words, what it points at: `{target|word}`, with `word` until one is chosen. */
const TARGET = /\{target(?:\|([^}]*))?\}/g;
/** Room a target's name may take in the line, characters (a name such as "Deadfall Pile"). */
const TARGET_ROOM = 14;

/** No two steps in one place, and every line short enough for an upright phone. */
export function checkGuideSteps(defs: readonly GuideStepFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  const seen = new Map<number, string>();
  for (const d of defs) {
    const other = seen.get(d.order);
    if (other !== undefined) {
      out.push({ id: d.id, path: ['order'], message: `Same order as ${other}` });
    }
    seen.set(d.order, d.id);
    if ((d.done === undefined) === (d.while === undefined)) {
      out.push({ id: d.id, path: ['done'], message: 'Needs exactly one of done or while' });
    }
    const lines = [d.text, d.again, d.far].filter((l) => l !== undefined);
    const texts = lines.flatMap((l) => (typeof l === 'string' ? [l] : Object.values(l)));
    for (const t of texts) {
      if ((t.search(TARGET) >= 0 || t === d.far) && d.point === undefined) {
        out.push({ id: d.id, path: ['text'], message: 'Names {target} but points at nothing' });
      }
      if (t.replace(TARGET, 'x'.repeat(TARGET_ROOM)).length > MAX_GUIDE_TEXT) {
        out.push({ id: d.id, path: ['text'], message: `Longer than ${MAX_GUIDE_TEXT} characters` });
      }
    }
  }
  return out;
}

/**
 * One line of guidance for a new player's first minutes. The client shows the first step not
 * yet done or skipped, one at a time, in `order`, and drops it once `done` holds. Read from the
 * sim's events and the phase clock only; it decides nothing in the game.
 */
const GuideStepType = defineContentType(
  'guide-step',
  z.object({
    /** Position in the sequence, lowest first. */
    order: z.number().int().min(0),
    /**
     * The line, in the game's own voice: short, and saying how (which button). `{target|word}`
     * names what the step points at, as its marker does ("the supply crate"), with `word` until
     * one is chosen (#393).
     */
    text: LocalizableText,
    /**
     * The line instead, when the step comes back after a later one was done (#397, the
     * supervisor's play of 7: after equipping the first stick the line asked for a stick again,
     * with no word of why: the torch takes another). The same rules as `text`. `text` when absent.
     */
    again: LocalizableText.optional(),
    /** When the step is done: every step in the sequence has one; a `while` step has none. */
    done: GuideDone.optional(),
    /**
     * Show the step whenever this state holds (or every state of a list), ahead of the sequence
     * (see `GUIDE_STATES`). Where several such steps hold, the lowest order shows.
     */
    while: z.union([z.enum(GUIDE_STATES), z.array(z.enum(GUIDE_STATES)).min(1)]).optional(),
    /** Skip the step in a game that has none of what it asks for. */
    skip: z.enum(GUIDE_SKIPS).optional(),
    /** Where a marker points while the step shows. */
    point: GuidePoint.optional(),
    /**
     * The parts of the day the step shows in (#393: the sticks hint gave way to the night). Out of
     * them it steps aside, and comes back when they come round. Every part when absent.
     */
    during: z.array(z.enum(PHASES)).min(1).optional(),
    /**
     * How long the step stays, ticked, once done, seconds (#393: the cooler's finds still lay on
     * the ground when the sticks' line came). A moment when absent.
     */
    linger: z.number().min(0).max(30).optional(),
    /**
     * Shows even in a fight, where every other step steps aside (#393, the supervisor: the fire is
     * what ends the siege, so "fire low" and "fire out" must show then). Not by default.
     */
    urgent: z.boolean().optional(),
    /**
     * Shows in a fight, unlike other steps, but is not urgent (#397, the owner met a Hollowed
     * bare-handed: how to take up the stick is the hint that helps then). Not by default.
     */
    inFight: z.boolean().optional(),
    /**
     * The line while Use does not yet name what the step points at (#397 rule 6: "press Search"
     * beside a grey Use): what to do from where the player stands ("Go to the supply crate").
     * `text`, which names the button, shows once the button says it. The same rules as `text`;
     * only for a step that points at something.
     */
    far: LocalizableText.optional(),
    /** The control the step asks for (`GUIDE_CONTROLS`): lit while the step shows. None by default. */
    asks: z.enum(GUIDE_CONTROLS).optional(),
  }),
  { check: checkGuideSteps },
);
export default GuideStepType;
export type GuideStepDef = ContentOf<typeof GuideStepType>;
