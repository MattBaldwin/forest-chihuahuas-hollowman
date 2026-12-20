import MusicCueType from '../../types/music-cue';

/** Tension (out in the dark, or something near): the dread drone with a bass shimmer. Agent's choice (#75). */
export default MusicCueType.define({
  id: 'music-cue.tension',
  state: 'TENSION',
  layers: [
    { sound: 'sound.dread-drone', gainDb: -3 },
    { sound: 'sound.tension-shimmer', gainDb: -9 },
  ],
  fadeInSeconds: 5,
  fadeOutSeconds: 6,
  holdSeconds: 8,
});
