import SoundType from '../../types/sound';

/** Wading through shallow water: feet lifted out and set back in (#242). */
export default SoundType.define({
  id: 'sound.footsteps-wade',
  bus: 'SFX',
  variations: [{ asset: 'foley/footsteps-wade' }],
  gainDb: -3,
  loopSeconds: 8,
  spatial: { refDistance: 2, maxDistance: 35, rolloff: 1.2 },
});
