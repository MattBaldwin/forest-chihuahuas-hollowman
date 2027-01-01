import SoundType from '../../types/sound';

/**
 * What a Hollowed screams as it starts to run at someone (#492): a breath drawn in by campers' voices
 * gone wrong, in six takes of two to four seconds. It rises and is cut off as the blow comes, and
 * stays under a blow that lands (`tools/audio-library/src/screams.ts`).
 */
export default SoundType.define({
  id: 'sound.rush-scream',
  bus: 'VOCAL',
  variations: ['a', 'b', 'c', 'd', 'e', 'f'].map((take) => ({
    asset: `creature/rush-scream-${take}`,
  })),
  gainDb: 5.5,
  pitchJitter: 0.015,
  spatial: { refDistance: 10, maxDistance: 60, rolloff: 0.4 },
});
