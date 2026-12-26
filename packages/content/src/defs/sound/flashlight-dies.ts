import SoundType from '../../types/sound';

/**
 * The flashlight dies (#380): its own switch, dull and low, the click of a light that will not
 * come back on. Only its holder hears it. The recording is the switch's (`ASSETS.md`); no new
 * asset.
 */
export default SoundType.define({
  id: 'sound.flashlight-dies',
  bus: 'UI',
  variations: [{ asset: 'foley/flashlight-click' }],
  gainDb: -4,
  rate: 0.5,
  pitchJitter: 0.02,
});
