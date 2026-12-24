import SoundEmitterType from '../../types/sound-emitter';

/**
 * Running water, heard where the water is (#242): the three nearest stretches of any stream sound
 * from the point of each nearest the listener. Full at the bank, fading out by about 42 m
 * (30 m plus the 12 m fade). Deep pools run slower and quieter than shallow riffles. Agent's
 * choice (#242).
 */
export default SoundEmitterType.define({
  id: 'sound-emitter.stream',
  anchor: { type: 'WATER', features: ['STREAM'], maxVoices: 3, stretchLength: 40, deepGainDb: -5 },
  height: 0.2,
  layers: [{ sound: 'sound.creek', fadeDistance: [0, 30], fadeWidth: 12 }],
});
