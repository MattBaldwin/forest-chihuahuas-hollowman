import SoundType from '../../types/sound';

/** The camp fire up close: roar, hiss and pops. */
export default SoundType.define({
  id: 'sound.campfire-near',
  bus: 'SFX',
  variations: [{ asset: 'foley/campfire-near' }],
  loopSeconds: 30,
  spatial: { refDistance: 3, maxDistance: 60, rolloff: 1 },
});
