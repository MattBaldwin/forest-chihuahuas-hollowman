import { ENTITY_KINDS, MOVEMENT_MODES } from '@fch/protocol';
import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { ref } from '../schema/refs';

/** The ground under an entity's feet, as an emitter tells it apart (#242). */
export const EMITTER_SURFACES = ['DRY', 'WATER'] as const;
export type EmitterSurface = (typeof EMITTER_SURFACES)[number];

/** Terrain features that hold water (the `STREAM` and `BOG` terrain feature types). */
export const WATER_FEATURES = ['STREAM', 'BOG'] as const;
export type WaterFeature = (typeof WATER_FEATURES)[number];

/**
 * Where an emitter's sound comes from (#75): every entity of a kind (players, chihuahuas,
 * enemies), a fixed place in the camp, or the world's water (#242).
 */
export const EmitterAnchor = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('ENTITY'),
    kind: z.enum(ENTITY_KINDS),
    /** Only while the entity moves like this (players report a movement mode). Omitted: always. */
    movement: z.array(z.enum(MOVEMENT_MODES)).min(1).optional(),
    /**
     * Only while the entity's feet are on this surface (#242): `WATER` when it stands in a stream
     * or bog, `DRY` otherwise. Omitted: either.
     */
    surface: z.enum(EMITTER_SURFACES).optional(),
  }),
  z.strictObject({
    /** The camp fire, at the camp's centre. */
    type: z.literal('CAMP_FIRE'),
  }),
  z.strictObject({
    /**
     * The world's watercourses (#242): the sound comes from the nearest point of each nearby
     * stretch of water (a shallow or deep section of a stream, split into pieces of at most
     * `stretchLength` metres), following the listener along the bank.
     */
    type: z.literal('WATER'),
    /** Which water sounds: streams and rivers (flowing) and/or bogs (still). */
    features: z.array(z.enum(WATER_FEATURES)).min(1).default(['STREAM']),
    /** At most this many stretches sound at once: the nearest to the listener. */
    maxVoices: z.number().int().min(1).max(8).default(3),
    /** Longest stretch one voice stands for, in metres. */
    stretchLength: z.number().min(5).max(200).default(40),
    /** Level change on deep stretches (slow, quiet water) relative to shallow riffles. */
    deepGainDb: z.number().min(-60).max(12).default(0),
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
  }),
);
export default SoundEmitterType;
export type SoundEmitterDef = ContentOf<typeof SoundEmitterType>;
