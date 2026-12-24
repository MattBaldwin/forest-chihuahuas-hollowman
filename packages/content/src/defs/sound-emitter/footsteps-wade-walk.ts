import SoundEmitterType from '../../types/sound-emitter';

/** Wading (walk): every player whose feet are in water sloshes instead of crunching leaves (#242). */
export default SoundEmitterType.define({
  id: 'sound-emitter.footsteps-wade-walk',
  anchor: { type: 'ENTITY', kind: 'PLAYER', movement: ['WALK'], surface: 'WATER' },
  layers: [{ sound: 'sound.footsteps-wade', rate: 1 }],
});
