import SoundEmitterType from '../../types/sound-emitter';

/** Wading (crouch): every player whose feet are in water sloshes instead of crunching leaves (#242). */
export default SoundEmitterType.define({
  id: 'sound-emitter.footsteps-wade-crouch',
  anchor: { type: 'ENTITY', kind: 'PLAYER', movement: ['CROUCH'], surface: 'WATER' },
  layers: [{ sound: 'sound.footsteps-wade', rate: 0.7, gainDb: -9 }],
});
