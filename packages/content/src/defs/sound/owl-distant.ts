import SoundType from '../../types/sound';

/** A tawny owl far off in the trees. */
export default SoundType.define({
  id: 'sound.owl-distant',
  bus: 'AMBIENCE',
  variations: [{ asset: 'ambience/owl-distant' }],
  pitchJitter: 0.06,
  spatial: { refDistance: 20, maxDistance: 250, rolloff: 0.6 },
});
