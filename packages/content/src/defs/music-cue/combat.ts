import MusicCueType from '../../types/music-cue';

/** Combat: a timpani heartbeat over the drone; comes in fast, leaves slowly. Agent's choice (#75). */
export default MusicCueType.define({
  id: 'music-cue.combat',
  state: 'COMBAT',
  layers: [
    { sound: 'sound.combat-pulse', gainDb: -3 },
    { sound: 'sound.dread-drone', gainDb: -10 },
  ],
  fadeInSeconds: 1.5,
  fadeOutSeconds: 5,
  holdSeconds: 6,
});
