import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { AssetRef, LocalizableText } from '../schema/primitives';
import { Vec3 } from '../schema/scenery';

/**
 * What the client draws for a camp prop. `CAMPFIRE` is the procedural fire (stones, logs, coals
 * and flames, sized by the look); `MODEL` is a glTF asset, scaled, with an optional hanging lamp
 * the lighting attaches a lantern light to.
 */
const CampPropVisual = z.discriminatedUnion('type', [
  z.object({ type: z.literal('CAMPFIRE') }),
  z.object({
    type: z.literal('MODEL'),
    model: AssetRef,
    scale: z.number().positive().default(1),
    /** Where its lamp hangs, metres in the prop's space (+Y up), if it has one. */
    lamp: Vec3.optional(),
  }),
]);

/**
 * A fixed thing in the camp (#280): the fire, the lantern post, and later the tent and built
 * structures (#53, #55). Worldgen places each one at the camp centre plus `offset`, on the
 * ground, and gives it an upright cylinder collider the sim, the server, prediction and the
 * camera all share. Players walk around it and spawn clear of it.
 */
const CampPropType = defineContentType(
  'camp-prop',
  z.object({
    name: LocalizableText,
    /** Metres from the camp centre on the ground plane, `[x, z]`. */
    offset: z.tuple([z.number(), z.number()]),
    /** Turn about +Y, radians. */
    yaw: z.number().default(0),
    /** The lowest camp tier it stands in (tier 1 is the starting camp). */
    minCampTier: z.number().int().min(1).default(1),
    collider: z.object({
      radius: z.number().positive(),
      height: z.number().positive(),
      /**
       * `false` for something nobody may stand on (the fire): a character that lands on top is
       * slid off its edge. Low props need it, because a jump clears them.
       */
      standable: z.boolean().default(true),
    }),
    visual: CampPropVisual,
    /**
     * What the sim makes of it, if anything: `STASH` is the shared camp stash (#38), which stands
     * where this prop does and is reached from its collider's edge. At most one prop per role.
     */
    role: z.enum(['STASH']).optional(),
  }),
);
export default CampPropType;
export type CampPropDef = ContentOf<typeof CampPropType>;
