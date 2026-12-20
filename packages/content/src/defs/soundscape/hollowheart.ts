import SoundscapeType from '../../types/soundscape';

/** The lair: the low wind over everything, the forest's own life nearly gone. Agent's choice (#75). */
export default SoundscapeType.define({
  id: 'soundscape.hollowheart',
  zone: 'zone.hollowheart',
  phases: {
    DAY: [
      { sound: 'sound.deep-wind', gainDb: -6 },
      { sound: 'sound.autumn-day', gainDb: -10 },
    ],
    DUSK: [
      { sound: 'sound.deep-wind', gainDb: -3 },
      { sound: 'sound.autumn-night', gainDb: -10 },
    ],
    NIGHT: [{ sound: 'sound.deep-wind' }, { sound: 'sound.autumn-night', gainDb: -12 }],
    DAWN: [
      { sound: 'sound.deep-wind', gainDb: -4 },
      { sound: 'sound.autumn-night', gainDb: -12 },
    ],
  },
  scatter: [
    {
      sound: 'sound.wood-creak',
      phases: ['DAY', 'DUSK', 'NIGHT', 'DAWN'],
      everySeconds: [15, 40],
      distance: [15, 50],
    },
    {
      sound: 'sound.hollowman-growl-distant',
      phases: ['DUSK', 'NIGHT'],
      everySeconds: [40, 100],
      distance: [60, 130],
    },
  ],
});
