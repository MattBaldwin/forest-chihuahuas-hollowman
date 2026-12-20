import SoundEmitterType from '../../types/sound-emitter';

/**
 * The camp fire: its close roar inside the clearing, giving way to the far, muffled crackle as
 * you walk out to the treeline. Agent's choice (#75).
 */
export default SoundEmitterType.define({
  id: 'sound-emitter.camp-fire',
  anchor: { type: 'CAMP_FIRE' },
  height: 0.6,
  layers: [
    { sound: 'sound.campfire-near', fadeDistance: [0, 16], fadeWidth: 8 },
    { sound: 'sound.campfire-far', fadeDistance: [12, 200], fadeWidth: 8, gainDb: -2 },
  ],
});
