import SoundType from '../../types/sound';

/** Hollowheart accent: a low, moaning wind. */
export default SoundType.define({
  id: 'sound.deep-wind',
  bus: 'AMBIENCE',
  variations: [{ asset: 'ambience/deep-wind' }],
  loopSeconds: 30,
});
