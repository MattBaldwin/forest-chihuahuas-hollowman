import SoundType from '../../types/sound';

/** The camp fire heard from the treeline. */
export default SoundType.define({
  id: 'sound.campfire-far',
  bus: 'SFX',
  variations: [{ asset: 'foley/campfire-far' }],
  loopSeconds: 30,
  spatial: { refDistance: 14, maxDistance: 200, rolloff: 0.6 },
});
