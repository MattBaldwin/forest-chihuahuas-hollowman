import SoundType from '../../types/sound';

/** A chihuahua growling low at something in the dark. */
export default SoundType.define({
  id: 'sound.chihuahua-growl',
  bus: 'VOCAL',
  variations: [{ asset: 'creature/chihuahua-growl' }],
  pitchJitter: 0.06,
  spatial: { refDistance: 2, maxDistance: 30, rolloff: 1 },
});
