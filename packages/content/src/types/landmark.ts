import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { DEFAULT_MAX_SITE_SLOPE, RadialBand, SiteSetting } from '../schema/placement';
import { AssetRef, LocalizableText } from '../schema/primitives';
import { ref } from '../schema/refs';
import { Blocker, Hook, Placeholder } from '../schema/scenery';

/**
 * A hand-authored set-piece slot (bible → World: "hand-authored landmark set-pieces placed by
 * the generator"): the Hollowman's lair, a fire lookout, a drowned mill. Worldgen reserves a
 * clear site for each one; later issues fill the slot with a `setPiece` model and its
 * encounters. Until then the `placeholder` marks it.
 */
const LandmarkType = defineContentType(
  'landmark',
  z.object({
    name: LocalizableText,
    /** Zones it can stand in. */
    zones: z.array(ref('zone')).min(1),
    /** How many each world gets. */
    count: z.number().int().positive().default(1),
    /** Footprint radius: trees, rocks and points of interest keep out of it. */
    radius: z.number().positive(),
    /** Where across its ring it stands (0 = inner edge, 1 = outer edge). */
    band: RadialBand.default([0.2, 0.8]),
    setting: SiteSetting.default('DRY'),
    maxSlope: z.number().positive().default(DEFAULT_MAX_SITE_SLOPE),
    /** The hand-authored model that fills the slot (added by a later issue). */
    setPiece: AssetRef.optional(),
    placeholder: Placeholder,
    blocker: Blocker.optional(),
    hooks: z.array(Hook).default([]),
  }),
);
export default LandmarkType;
export type LandmarkDef = ContentOf<typeof LandmarkType>;
