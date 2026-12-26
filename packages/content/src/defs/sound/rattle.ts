import SoundType from '../../types/sound';

/**
 * A Rattler skittering in the dark (#49): a slowed toy rattle over clattering wooden joints.
 * Looped on each Rattler, heard well before it is seen.
 */
export default SoundType.define({
  id: 'sound.rattle',
  bus: 'SFX',
  variations: [{ asset: 'creature/rattle' }],
  loopSeconds: 5,
  spatial: { refDistance: 2, maxDistance: 45, rolloff: 1 },
});
