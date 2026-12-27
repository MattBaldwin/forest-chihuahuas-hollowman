import SoundEmitterType from '../../types/sound-emitter';

/**
 * A Hollowed drags its feet through the leaves (#394): slower and lower than a person walks, so that
 * one going round the fire is heard before it is seen. Agent's choice: the rate, range and level.
 */
export default SoundEmitterType.define({
  id: 'sound-emitter.hollowed-steps',
  anchor: { type: 'ENTITY', kind: 'ENEMY', enemy: 'enemy.hollowed', onTheMove: true },
  // The nearest two: more would be a crowd, and a loop each on a phone.
  maxVoices: 2,
  layers: [{ sound: 'sound.footsteps-leaves', rate: 0.62, fadeDistance: [0, 22], fadeWidth: 6 }],
});
