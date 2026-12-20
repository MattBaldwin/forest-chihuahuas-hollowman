import MusicCueType from '../../types/music-cue';

/** Safe at the fire: a soft guitar inside the light. Agent's choice (#75). */
export default MusicCueType.define({
  id: 'music-cue.safe-at-fire',
  state: 'SAFE_AT_FIRE',
  layers: [{ sound: 'sound.fireside-guitar', gainDb: -7 }],
  fadeInSeconds: 5,
  fadeOutSeconds: 4,
  holdSeconds: 4,
});
