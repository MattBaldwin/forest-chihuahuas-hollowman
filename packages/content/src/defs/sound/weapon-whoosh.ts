import SoundType from '../../types/sound';

/** A weapon cutting the air (#310). */
export default SoundType.define({
  id: 'sound.weapon-whoosh',
  bus: 'SFX',
  variations: [{ asset: 'foley/weapon-whoosh-a' }, { asset: 'foley/weapon-whoosh-b' }],
  gainDb: -8,
  pitchJitter: 0.1,
  spatial: { refDistance: 4, maxDistance: 40, rolloff: 1 },
});
