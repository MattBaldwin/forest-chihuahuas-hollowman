import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { AssetRef } from '../schema/primitives';

/**
 * A creature's presence: what the world does when it is near. The effects fade in from
 * `radius` to full strength at `innerRadius`. `@fch/sim` computes the strengths
 * (`presence.ts`), and presentation applies them; nothing branches on the ID.
 */
const PresenceType = defineContentType(
  'presence',
  z
    .object({
      /** Effects start at this distance, metres. */
      radius: z.number().positive(),
      /** Effects are at full strength inside this distance, metres. */
      innerRadius: z.number().nonnegative(),
      /**
       * Extra fog density around the source at full strength (added to the scene's, per m). It
       * fades smoothly to nothing at `fogRadius`. A view ray through the source picks up as much
       * as a uniform sphere of this density would.
       */
      fogDensity: z.number().nonnegative(),
      /** How far the thicker fog reaches from the source, metres. */
      fogRadius: z.number().positive(),
      /** How much nearby ambient life (insects, birds) goes quiet at full strength, 0..1. */
      ambientSilence: z.number().min(0).max(1),
      /**
       * Lights gutter while the source is near their edge: the light dips by up to `depth`
       * (0..1) in uneven gusts at about `hz`, strongest when the source stands within `band`
       * metres of the light's edge. The safe radius never changes: only the output dips.
       */
      lightGutter: z.object({
        depth: z.number().min(0).max(1),
        hz: z.number().positive(),
        band: z.number().positive(),
      }),
      /** A low loop heard near the source (recorded library, #138), louder with strength. */
      loopSound: AssetRef.optional(),
    })
    .refine((p) => p.innerRadius < p.radius, {
      message: 'innerRadius must be inside radius',
      path: ['innerRadius'],
    }),
);
export default PresenceType;
export type PresenceDef = ContentOf<typeof PresenceType>;
