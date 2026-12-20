import SoundType from '../../types/sound';

/** Combat: a timpani heartbeat under tremolo double bass. */
export default SoundType.define({
  id: 'sound.combat-pulse',
  bus: 'MUSIC',
  variations: [{ asset: 'music/combat-pulse' }],
  loopSeconds: 16,
});
