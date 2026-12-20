import SoundType from '../../types/sound';

/** Walking through the leaf litter. */
export default SoundType.define({
  id: 'sound.footsteps-leaves',
  bus: 'SFX',
  variations: [{ asset: 'foley/footsteps-leaves' }],
  gainDb: -4,
  loopSeconds: 8,
  spatial: { refDistance: 2, maxDistance: 35, rolloff: 1.2 },
});
