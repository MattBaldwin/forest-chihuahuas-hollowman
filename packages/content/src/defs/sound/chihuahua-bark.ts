import SoundType from '../../types/sound';

/** A chihuahua barking a warning. */
export default SoundType.define({
  id: 'sound.chihuahua-bark',
  bus: 'VOCAL',
  variations: [{ asset: 'creature/chihuahua-bark' }],
  pitchJitter: 0.08,
  spatial: { refDistance: 2, maxDistance: 60, rolloff: 1 },
});
