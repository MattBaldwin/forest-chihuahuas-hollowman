import SoundscapeType from '../../types/soundscape';

/**
 * The late-autumn bed alone: the creek that used to run under it everywhere now sounds only from
 * the water itself (`sound-emitter.stream`, #242). Agent's choice (#75).
 */
export default SoundscapeType.define({
  id: 'soundscape.drowned-hollow',
  zone: 'zone.drowned-hollow',
  phases: {
    DAY: [{ sound: 'sound.autumn-day' }],
    DUSK: [
      { sound: 'sound.autumn-day', gainDb: -5 },
      { sound: 'sound.autumn-night', gainDb: -4 },
    ],
    NIGHT: [{ sound: 'sound.autumn-night' }],
    DAWN: [
      { sound: 'sound.autumn-night', gainDb: -4 },
      { sound: 'sound.autumn-day', gainDb: -6 },
    ],
  },
  scatter: [
    {
      sound: 'sound.night-call',
      phases: ['DUSK', 'NIGHT'],
      everySeconds: [25, 60],
      distance: [40, 110],
    },
    {
      sound: 'sound.crows-distant',
      phases: ['DAY', 'DUSK'],
      everySeconds: [30, 70],
      distance: [50, 120],
    },
    {
      sound: 'sound.branch-snap',
      phases: ['NIGHT'],
      everySeconds: [40, 100],
      distance: [20, 45],
      gainDb: -6,
    },
  ],
});
