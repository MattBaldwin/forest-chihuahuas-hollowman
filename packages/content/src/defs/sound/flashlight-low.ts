import SoundType from '../../types/sound';

/**
 * The flashlight starts to falter (#380): its own switch, played lower and slower, so it reads as
 * the same light's mechanism stuttering. Only its holder hears it. The recording is the switch's
 * (`ASSETS.md`); no new asset.
 */
export default SoundType.define({
  id: 'sound.flashlight-low',
  bus: 'UI',
  variations: [{ asset: 'foley/flashlight-click' }],
  gainDb: -9,
  rate: 0.72,
  pitchJitter: 0.03,
});
