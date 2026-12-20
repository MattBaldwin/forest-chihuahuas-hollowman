import SoundType from '../../types/sound';

/** A trunk creaking under weight. */
export default SoundType.define({
  id: 'sound.wood-creak',
  bus: 'AMBIENCE',
  variations: [{ asset: 'creature/wood-creak' }],
  pitchJitter: 0.08,
  spatial: { refDistance: 8, maxDistance: 150, rolloff: 0.8 },
});
