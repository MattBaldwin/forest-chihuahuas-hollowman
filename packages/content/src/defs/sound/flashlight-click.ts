import SoundType from '../../types/sound';

/** The flashlight switch. */
export default SoundType.define({
  id: 'sound.flashlight-click',
  bus: 'UI',
  variations: [{ asset: 'foley/flashlight-click' }],
  gainDb: -6,
  pitchJitter: 0.05,
});
