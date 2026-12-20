import SoundType from '../../types/sound';

/** The dread bed: slowed cello and bowed cymbal. */
export default SoundType.define({
  id: 'sound.dread-drone',
  bus: 'MUSIC',
  variations: [{ asset: 'music/dread-drone' }],
  loopSeconds: 30,
});
