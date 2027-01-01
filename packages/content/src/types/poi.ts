import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { DEFAULT_MAX_SITE_SLOPE, SiteSetting } from '../schema/placement';
import { LocalizableText } from '../schema/primitives';
import { ref } from '../schema/refs';
import { Hook, HookTag, Range } from '../schema/scenery';
import { PoiSlot } from './poi-part';

/**
 * A kind of point of interest: something to find out in the forest (a rotted picnic site, an
 * abandoned scout camp, a hollowed campsite). Worldgen places them by seed in the zones listed,
 * spaced apart by type and mixed so no route out of camp meets the same kind twice in a row
 * (bible → Exploration variety). Each one is assembled from `poi-part`s of its `parts.group`,
 * one pick per slot, so no two look the same.
 */
const PoiType = defineContentType(
  'poi',
  z.object({
    name: LocalizableText,
    /** Zones it can appear in. */
    zones: z.array(ref('zone')).min(1),
    /** Relative chance among the points of interest eligible in a zone. */
    weight: z.number().positive(),
    /**
     * Mark it gives whoever enters it, once per player per day (#51). Hostile places only: most
     * have none, so exploring is never punished.
     */
    mark: z.number().positive().max(20).optional(),
    /** Footprint radius: trees and rocks keep out of it. */
    radius: z.number().positive(),
    /** Every eligible ring gets at least this many (bible: hollowed campsites in every ring). */
    minPerRing: z.number().int().nonnegative().default(0),
    /** Two of this kind are never closer than this (anti-repetition). */
    minSpacing: z.number().nonnegative(),
    setting: SiteSetting.default('DRY'),
    maxSlope: z.number().positive().default(DEFAULT_MAX_SITE_SLOPE),
    parts: z.object({
      /** The `poi-part` group its parts come from. */
      group: HookTag,
      /** How many parts fill each slot. A slot with no parts in the group is skipped. */
      slots: z
        .array(z.object({ slot: PoiSlot, count: Range }))
        .min(1)
        .refine((s) => new Set(s.map((x) => x.slot)).size === s.length, 'Each slot once'),
    }),
    /** Never repeat the same combination of parts within a world (one session). */
    uniqueVariants: z.boolean().default(false),
    /**
     * `SECTOR` (the default): one of a ring's sites, one to a sector. `TRAILSIDE` (#442): a small
     * find beside a trail, placed wherever a trail would otherwise go too long with nothing to
     * walk towards; it takes no sector and counts in no ring's variety.
     */
    placement: z.enum(['SECTOR', 'TRAILSIDE']).default('SECTOR'),
    /** Extra Scare Director hooks around the site, in its space. */
    hooks: z.array(Hook).default([]),
  }),
);
export default PoiType;
export type PoiDef = ContentOf<typeof PoiType>;
