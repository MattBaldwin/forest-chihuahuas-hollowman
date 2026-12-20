import SoundscapeType from '../../types/soundscape';

/** A cold stream running under the late-autumn bed. Agent's choice (#75). */
export default SoundscapeType.define({
  id: 'soundscape.drowned-hollow',
  zone: 'zone.drowned-hollow',
  phases: {
    DAY: [{ sound: 'sound.autumn-day' }, { sound: 'sound.creek', gainDb: -6 }],
    DUSK: [
      { sound: 'sound.autumn-day', gainDb: -5 },
      { sound: 'sound.autumn-night', gainDb: -4 },
      { sound: 'sound.creek', gainDb: -6 },
    ],
    NIGHT: [{ sound: 'sound.autumn-night' }, { sound: 'sound.creek', gainDb: -5 }],
    DAWN: [
      { sound: 'sound.autumn-night', gainDb: -4 },
      { sound: 'sound.autumn-day', gainDb: -6 },
      { sound: 'sound.creek', gainDb: -6 },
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
