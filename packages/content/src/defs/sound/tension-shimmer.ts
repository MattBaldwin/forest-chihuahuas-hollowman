import SoundType from '../../types/sound';

/** Tension: double bass harmonics in tremolo. */
export default SoundType.define({
  id: 'sound.tension-shimmer',
  bus: 'MUSIC',
  variations: [{ asset: 'music/tension-shimmer' }],
  loopSeconds: 24,
});
