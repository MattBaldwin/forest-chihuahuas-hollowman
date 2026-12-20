import SoundscapeType from '../../types/soundscape';

/** Wind hissing through the pines over the late-autumn bed. Agent's choice (#75). */
export default SoundscapeType.define({
  id: 'soundscape.whispering-pines',
  zone: 'zone.whispering-pines',
  phases: {
    DAY: [{ sound: 'sound.autumn-day' }, { sound: 'sound.pines-wind', gainDb: -8 }],
    DUSK: [
      { sound: 'sound.autumn-day', gainDb: -5 },
      { sound: 'sound.autumn-night', gainDb: -4 },
      { sound: 'sound.pines-wind', gainDb: -5 },
    ],
    NIGHT: [{ sound: 'sound.autumn-night' }, { sound: 'sound.pines-wind', gainDb: -3 }],
    DAWN: [
      { sound: 'sound.autumn-night', gainDb: -4 },
      { sound: 'sound.autumn-day', gainDb: -6 },
      { sound: 'sound.pines-wind', gainDb: -6 },
    ],
  },
  scatter: [
    {
      sound: 'sound.night-call',
      phases: ['DUSK', 'NIGHT'],
      everySeconds: [20, 50],
      distance: [40, 110],
    },
    {
      sound: 'sound.crows-distant',
      phases: ['DAY'],
      everySeconds: [40, 90],
      distance: [60, 140],
      gainDb: -4,
    },
    {
      sound: 'sound.wood-creak',
      phases: ['NIGHT', 'DAWN'],
      everySeconds: [30, 80],
      distance: [20, 60],
      gainDb: -4,
    },
  ],
});
