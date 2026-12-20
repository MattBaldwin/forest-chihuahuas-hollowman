import SoundType from '../../types/sound';

/** A branch snapping somewhere out in the dark. */
export default SoundType.define({
  id: 'sound.branch-snap',
  bus: 'SFX',
  variations: [{ asset: 'creature/branch-snap' }],
  pitchJitter: 0.1,
  spatial: { refDistance: 4, maxDistance: 120, rolloff: 1 },
});
