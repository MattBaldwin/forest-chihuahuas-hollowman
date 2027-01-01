import { z } from 'zod';
import { defineContentType, type ContentOf } from '../registry';
import { AssetRef } from '../schema/primitives';

/**
 * Mixer buses a sound plays through (#75). Each has its own volume setting; `MASTER` sits above
 * them all and is not a bus a sound can name.
 */
export const AUDIO_BUSES = ['MUSIC', 'SFX', 'AMBIENCE', 'VOCAL', 'UI'] as const;
export const AudioBus = z.enum(AUDIO_BUSES);
export type AudioBus = z.infer<typeof AudioBus>;

/** Loudest gain a definition may ask for, in dB (a sanity bound for typos). */
export const MAX_SOUND_GAIN_DB = 12;

const GainDb = z.number().min(-60).max(MAX_SOUND_GAIN_DB);

/** One recording a sound can play. */
export const SoundVariation = z.strictObject({
  /** The recorded library file, `<category>/<name>` (the client picks Opus or its AAC twin). */
  asset: AssetRef,
  /** Relative chance of picking this variation. */
  weight: z.number().positive().default(1),
  /** Level of this variation relative to the others. */
  gainDb: GainDb.default(0),
});
export type SoundVariation = z.infer<typeof SoundVariation>;

/** How a positional sound falls off with distance (Web Audio `PannerNode`, inverse model). */
export const SpatialFalloff = z
  .strictObject({
    /** Metres within which the sound plays at full level. */
    refDistance: z.number().positive(),
    /** Metres beyond which it gets no quieter (and is culled). */
    maxDistance: z.number().positive(),
    /** How fast it falls off between the two (1 is physical). */
    rolloff: z.number().nonnegative().default(1),
  })
  .refine((s) => s.maxDistance > s.refDistance, 'maxDistance must be beyond refDistance');
export type SpatialFalloff = z.infer<typeof SpatialFalloff>;

/**
 * A sound the game can play (#75): an ID mapped to a pool of recorded variations, the bus it
 * plays through, and how it plays. Systems name sounds by ID, never by file, so swapping or
 * adding a recording is a content change. Every file is a recording (docs/design/audio-direction.md).
 */
const SoundType = defineContentType(
  'sound',
  z.object({
    bus: AudioBus,
    /** The variation pool: one is picked per play, weighted, never the same one twice running. */
    variations: z.array(SoundVariation).min(1),
    /** Overall level, dB. */
    gainDb: GainDb.default(0),
    /** Random playback-rate change per play, ± this fraction (0.05 = ±5 %). */
    pitchJitter: z.number().min(0).max(0.5).default(0),
    /** Random level change per play, ± this many dB (#487). */
    gainJitterDb: z.number().min(0).max(6).default(0),
    /**
     * Playback rate (pitch and speed together), before the jitter: below 1 plays a recording
     * lower and slower, so one recording can serve several sounds (#380). Omitted: 1.
     */
    rate: z.number().min(0.25).max(4).optional(),
    /**
     * Loops seamlessly at this designed length in seconds. Codec padding makes a decoded file a
     * few ms longer, so the player loops at `loopEnd` = this length (audio direction, rule 6).
     */
    loopSeconds: z.number().positive().optional(),
    /** Positional (HRTF-panned in the world). Omitted: plays to both ears unpanned. */
    spatial: SpatialFalloff.optional(),
  }),
);
export default SoundType;
export type SoundDef = ContentOf<typeof SoundType>;
