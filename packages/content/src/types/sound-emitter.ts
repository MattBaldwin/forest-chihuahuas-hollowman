import { ENTITY_KINDS, MOVEMENT_MODES } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { ref } from '../schema/refs';

/**
 * Where an emitter's sound comes from (#75): every entity of a kind (players, chihuahuas,
 * enemies), or a fixed place in the camp.
 */
export const EmitterAnchor = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('ENTITY'),
    kind: z.enum(ENTITY_KINDS),
    /** Only while the entity moves like this (players report a movement mode). Omitted: always. */
    movement: z.array(z.enum(MOVEMENT_MODES)).min(1).optional(),
    /** Only on enemies of this type (#49: a Rattler's rattle). Omitted: every one of the kind. */
    enemy: ref('enemy').optional(),
    /** Only while it gets anywhere: the steps of one that says nothing of how it moves (#394). */
    onTheMove: z.boolean().optional(),
  }),
  z.strictObject({
    /** The camp fire, at the camp's centre. */
    type: z.literal('CAMP_FIRE'),
  }),
]);
export type EmitterAnchor = z.infer<typeof EmitterAnchor>;

/**
 * A looping layer of an emitter. `fadeDistance` crossfades layers by the listener's distance:
 * the near fire's roar gives way to the far fire's muffled crackle.
 */
export const EmitterLayer = z.strictObject({
  sound: ref('sound'),
  gainDb: z.number().min(-60).max(12).default(0),
  /** Playback rate (pace of footsteps, for example). */
  rate: z.number().min(0.25).max(4).default(1),
  /** Plays fully between these distances, fading over `fadeWidth` metres outside them. */
  fadeDistance: z
    .tuple([z.number().nonnegative(), z.number().positive()])
    .refine(([lo, hi]) => hi > lo, 'The range must be [min, max]')
    .optional(),
  fadeWidth: z.number().positive().default(4),
});
export type EmitterLayer = z.infer<typeof EmitterLayer>;

/**
 * A looping positional sound attached to something in the world (#75): footsteps on every
 * moving player, the crackle of the camp fire. Spatial, HRTF-panned, and attenuated and muffled
 * with distance by the client.
 */
const SoundEmitterType = defineContentType(
  'sound-emitter',
  z.object({
    anchor: EmitterAnchor,
    /** Metres above the anchor's ground position the sound comes from. */
    height: z.number().min(-5).max(20).default(0),
    layers: z.array(EmitterLayer).min(1),
    /**
     * At most this many of its anchors sound at once, the nearest (#49: a pack of Rattlers).
     * Omitted: every one in range.
     */
    maxVoices: z.number().int().min(1).max(16).optional(),
  }),
);
export default SoundEmitterType;
export type SoundEmitterDef = ContentOf<typeof SoundEmitterType>;
