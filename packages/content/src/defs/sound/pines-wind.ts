import SoundType from '../../types/sound';

/** Whispering Pines accent: gusts hissing through pines. */
export default SoundType.define({
  id: 'sound.pines-wind',
  bus: 'AMBIENCE',
  variations: [{ asset: 'ambience/pines-wind' }],
  loopSeconds: 30,
});
