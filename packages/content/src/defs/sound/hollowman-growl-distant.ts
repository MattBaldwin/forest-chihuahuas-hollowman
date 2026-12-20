import SoundType from '../../types/sound';

/** A deep growl from far away in the trees. */
export default SoundType.define({
  id: 'sound.hollowman-growl-distant',
  bus: 'VOCAL',
  variations: [{ asset: 'creature/hollowman-growl-distant' }],
  pitchJitter: 0.05,
  spatial: { refDistance: 25, maxDistance: 300, rolloff: 0.5 },
});
