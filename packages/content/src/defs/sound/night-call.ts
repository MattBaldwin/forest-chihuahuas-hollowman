import SoundType from '../../types/sound';

/**
 * Something out in the night forest: a pool of the far owl, a creaking trunk and a snapping
 * branch, so scattered night sounds never settle into a pattern.
 */
export default SoundType.define({
  id: 'sound.night-call',
  bus: 'AMBIENCE',
  variations: [
    { asset: 'ambience/owl-distant', weight: 3 },
    { asset: 'creature/wood-creak', weight: 2, gainDb: -3 },
    { asset: 'creature/branch-snap', weight: 1, gainDb: -6 },
  ],
  pitchJitter: 0.08,
  spatial: { refDistance: 15, maxDistance: 250, rolloff: 0.7 },
});
