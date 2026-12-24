/** The audio content types (#75): sounds, zone soundscapes, music cues and emitters. */
export {
  default as SoundType,
  AUDIO_BUSES,
  AudioBus,
  MAX_SOUND_GAIN_DB,
  SoundVariation,
  SpatialFalloff,
  type SoundDef,
} from './types/sound';
export {
  default as SoundscapeType,
  SoundscapeLayer,
  SoundscapeScatter,
  checkSoundscapes,
  type SoundscapeDef,
} from './types/soundscape';
export {
  default as MusicCueType,
  MUSIC_STATES,
  MusicState,
  checkMusicCues,
  type MusicCueDef,
} from './types/music-cue';
export {
  default as SoundEmitterType,
  EmitterAnchor,
  EmitterLayer,
  EMITTER_SURFACES,
  WATER_FEATURES,
  type EmitterSurface,
  type SoundEmitterDef,
  type WaterFeature,
} from './types/sound-emitter';
