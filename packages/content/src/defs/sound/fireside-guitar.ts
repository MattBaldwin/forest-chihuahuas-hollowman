import SoundType from '../../types/sound';

/** Safe at the fire: a soft fingerpicked guitar. */
export default SoundType.define({
  id: 'sound.fireside-guitar',
  bus: 'MUSIC',
  variations: [{ asset: 'music/fireside-guitar' }],
  loopSeconds: 28,
});
