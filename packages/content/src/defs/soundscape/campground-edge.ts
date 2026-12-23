import SoundscapeType from '../../types/soundscape';

/** The first ring: the late-autumn bed alone, with the odd far call. Agent's choice (#75). */
export default SoundscapeType.define({
  id: 'soundscape.campground-edge',
  zone: 'zone.campground-edge',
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
      phases: ['DAY', 'DAWN'],
      everySeconds: [35, 80],
      distance: [60, 140],
      gainDb: -4,
    },
    {
      sound: 'sound.branch-snap',
      phases: ['NIGHT'],
      everySeconds: [60, 140],
      distance: [25, 50],
      gainDb: -8,
    },
  ],
});
