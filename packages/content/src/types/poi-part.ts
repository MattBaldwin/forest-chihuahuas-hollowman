import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { AssetRef, LocalizableText } from '../schema/primitives';
import { Blocker, Figure, Hook, HookTag, Placeholder, Range } from '../schema/scenery';

/**
 * The slots a modular point of interest is assembled from (bible → Exploration variety,
 * "Hollowed campsites"): a shelter (tent, vehicle, lean-to), scattered belongings, the
 * hollowed occupant or their remains, a journal or lore scrap, loot, and Scare Director hooks.
 */
export const POI_SLOTS = ['SHELTER', 'BELONGINGS', 'OCCUPANT', 'LORE', 'LOOT', 'SCARE'] as const;
export const PoiSlot = z.enum(POI_SLOTS);
export type PoiSlot = z.infer<typeof PoiSlot>;

/** Where in the point of interest a part goes: the middle, or somewhere around it. */
export const PART_PLACEMENTS = ['CENTRE', 'AROUND'] as const;

/**
 * One interchangeable piece of a modular point of interest. A `poi` lists the slots it is
 * built from and the group its parts come from; worldgen picks one part per slot (weighted,
 * filtered by zone) so no two are alike. Add a part file to add variety; no code changes.
 */
const PoiPartType = defineContentType(
  'poi-part',
  z.object({
    name: LocalizableText,
    /** The families of points of interest it can appear in (`poi.parts.group`). */
    groups: z.array(HookTag).min(1),
    slot: PoiSlot,
    /** Relative chance among the group's parts for the same slot. */
    weight: z.number().positive().default(1),
    /** Rings where it can appear; empty means every ring. */
    rings: z.array(z.number().int().positive()).default([]),
    placement: z.enum(PART_PLACEMENTS).default('AROUND'),
    /** For `AROUND`: distance from the centre, as a fraction of the point's radius. */
    distance: Range.default([0.3, 0.85]),
    /** Shown until a glTF model replaces it. */
    placeholder: Placeholder,
    /** The body of whoever was here, drawn with the placeholder. */
    figure: Figure.optional(),
    /** The model that replaces the placeholder (art issues). */
    model: AssetRef.optional(),
    blocker: Blocker.optional(),
    /** Scare Director hooks on this part (tag and position in the part's space). */
    hooks: z.array(Hook).default([]),
    /** A journal page or lore scrap the player can read. */
    text: LocalizableText.optional(),
    /** Loot rolls here: a `container` on this part rolls its `loot-table` this many times (#37). */
    lootRolls: Range.optional(),
  }),
);
export default PoiPartType;
export type PoiPartDef = ContentOf<typeof PoiPartType>;
