import SoundType from '../../types/sound';

/**
 * A cold forest stream, heard from the water itself (#242): `sound-emitter.stream` places it on
 * the nearest stretches of every watercourse, so it swells at the bank and is gone ~40 m away.
 */
export default SoundType.define({
  id: 'sound.creek',
  bus: 'AMBIENCE',
  variations: [{ asset: 'ambience/creek' }],
  loopSeconds: 30,
  spatial: { refDistance: 4, maxDistance: 45, rolloff: 1 },
});
