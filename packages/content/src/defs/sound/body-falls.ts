import SoundType from '../../types/sound';
import { BLOW_GAIN_DB } from '../../schema/blow-sound-def';

/** A body struck down comes to lie on the ground (#487). */
export default SoundType.define({
  id: 'sound.body-falls',
  bus: 'SFX',
  variations: [{ asset: 'foley/body-falls' }],
  gainDb: BLOW_GAIN_DB,
  pitchJitter: 0.05,
  gainJitterDb: 1,
  spatial: { refDistance: 4, maxDistance: 60, rolloff: 1 },
});
