import SoundscapeType from '../../types/soundscape';

/** Crows by day; by night a low wind moans and something growls far off. Agent's choice (#75). */
export default SoundscapeType.define({
  id: 'soundscape.bone-orchard',
  zone: 'zone.bone-orchard',
  phases: {
    DAY: [{ sound: 'sound.autumn-day' }],
    DUSK: [
      { sound: 'sound.autumn-day', gainDb: -5 },
      { sound: 'sound.autumn-night', gainDb: -4 },
      { sound: 'sound.deep-wind', gainDb: -14 },
    ],
    NIGHT: [{ sound: 'sound.autumn-night' }, { sound: 'sound.deep-wind', gainDb: -10 }],
    DAWN: [
      { sound: 'sound.autumn-night', gainDb: -4 },
      { sound: 'sound.autumn-day', gainDb: -6 },
      { sound: 'sound.deep-wind', gainDb: -14 },
    ],
  },
  scatter: [
    {
      sound: 'sound.crows-distant',
      phases: ['DAY', 'DUSK'],
      everySeconds: [18, 45],
      distance: [40, 110],
      gainDb: 2,
    },
    {
      sound: 'sound.wood-creak',
      phases: ['DUSK', 'NIGHT'],
      everySeconds: [20, 50],
      distance: [20, 60],
    },
    {
      sound: 'sound.hollowman-growl-distant',
      phases: ['NIGHT'],
      everySeconds: [80, 180],
      distance: [80, 140],
      gainDb: -6,
    },
  ],
});
