import MusicCueType from '../../types/music-cue';

/** Calm (daylight, nothing near): two low cello swells, far back in the mix. Agent's choice (#75). */
export default MusicCueType.define({
  id: 'music-cue.calm',
  state: 'CALM',
  layers: [{ sound: 'sound.calm-cello', gainDb: -8 }],
  fadeInSeconds: 6,
  fadeOutSeconds: 6,
});
