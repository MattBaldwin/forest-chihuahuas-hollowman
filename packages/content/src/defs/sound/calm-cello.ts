import SoundType from '../../types/sound';

/** Calm: two low, distant cello swells. */
export default SoundType.define({
  id: 'sound.calm-cello',
  bus: 'MUSIC',
  variations: [{ asset: 'music/calm-cello' }],
  loopSeconds: 30,
});
