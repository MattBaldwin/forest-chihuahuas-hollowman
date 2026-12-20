import SoundType from '../../types/sound';

/** Crows calling far off in bare trees. */
export default SoundType.define({
  id: 'sound.crows-distant',
  bus: 'AMBIENCE',
  variations: [{ asset: 'ambience/crows-distant' }],
  pitchJitter: 0.08,
  spatial: { refDistance: 20, maxDistance: 250, rolloff: 0.6 },
});
