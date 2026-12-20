import SoundType from '../../types/sound';

/** The Hollowman breathing nearby. */
export default SoundType.define({
  id: 'sound.hollowman-breathing',
  bus: 'VOCAL',
  variations: [{ asset: 'creature/hollowman-breathing' }],
  pitchJitter: 0.04,
  spatial: { refDistance: 2, maxDistance: 40, rolloff: 1.2 },
});
