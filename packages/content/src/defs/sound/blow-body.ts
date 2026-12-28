import SoundType from '../../types/sound';

/** A weapon landing on a body (#310). */
export default SoundType.define({
  id: 'sound.blow-body',
  bus: 'SFX',
  variations: [{ asset: 'foley/blow-body' }],
  pitchJitter: 0.09,
  spatial: { refDistance: 4, maxDistance: 60, rolloff: 1 },
});
