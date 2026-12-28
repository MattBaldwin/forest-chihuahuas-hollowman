import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { LocalizableText } from '../schema/primitives';
import { HexColor } from '../schema/appearance';
import { Blocker, Range } from '../schema/scenery';

/** What a piece of ground cover is: worldgen scatters `ROCK`s and `FOLIAGE` separately. */
export const GROUND_COVER_CLASSES = ['ROCK', 'FOLIAGE'] as const;
export type GroundCoverClass = (typeof GROUND_COVER_CLASSES)[number];

/**
 * The shape the renderer builds: `STONE` (a single rock), `BOULDER` (a big split rock),
 * `FERN` (a fan of fronds), `SHRUB` (bare twiggy bush),
 * `LEAF_PILE` (a drift of fallen leaves), `BRANCH` (a fallen branch), `GRASS` (a tussock of
 * grass or reeds), `HERB` (a leafy stem or two: nettles, dock), `SAPLING` (a young hardwood),
 * `MUSHROOM` (a cluster of caps).
 */
export const GROUND_COVER_FORMS = [
  'STONE',
  'BOULDER',
  'FERN',
  'SHRUB',
  'LEAF_PILE',
  'BRANCH',
  'GRASS',
  'HERB',
  'SAPLING',
  'MUSHROOM',
] as const;
export type GroundCoverForm = (typeof GROUND_COVER_FORMS)[number];

/**
 * Rocks and undergrowth. Zones list what grows where (`zone.vegetation.groundCover`) and how
 * dense it is; worldgen scatters it with Poisson-disc sampling; a `blocker` makes a static
 * collider.
 */
const GroundCoverType = defineContentType(
  'ground-cover',
  z.object({
    name: LocalizableText,
    class: z.enum(GROUND_COVER_CLASSES),
    form: z.enum(GROUND_COVER_FORMS),
    /** Size (largest extent) of one piece. Each piece picks one in this range. */
    size: Range,
    color: HexColor,
    /** A second colour mixed in (lichen on rock, pale fronds). */
    colorAlt: HexColor.optional(),
    /** Living plants wither with the ring's vitality; dead ones look the same everywhere. */
    alive: z.boolean().default(false),
    /** A herb's leaves: toothed on a tall stem (nettle), or broad hearts held low. */
    leaf: z.enum(['SERRATED', 'HEART']).optional(),
    /** Collider, scaled with the piece's size (as for a piece of `size[1]`). None if absent. */
    blocker: Blocker.optional(),
    /** Weight multiplier near water (streams, bogs). */
    wetland: z.number().nonnegative().default(1),
  }),
);
export default GroundCoverType;
export type GroundCoverDef = ContentOf<typeof GroundCoverType>;
