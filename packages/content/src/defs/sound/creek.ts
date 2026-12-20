import SoundType from '../../types/sound';

/** Drowned Hollow accent: a cold forest stream. */
export default SoundType.define({
  id: 'sound.creek',
  bus: 'AMBIENCE',
  variations: [{ asset: 'ambience/creek' }],
  loopSeconds: 30,
});
