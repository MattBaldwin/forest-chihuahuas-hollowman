import SoundEmitterType from '../../types/sound-emitter';

/** Wading (sprint): every player whose feet are in water sloshes instead of crunching leaves (#242). */
export default SoundEmitterType.define({
  id: 'sound-emitter.footsteps-wade-sprint',
  anchor: { type: 'ENTITY', kind: 'PLAYER', movement: ['SPRINT'], surface: 'WATER' },
  layers: [{ sound: 'sound.footsteps-wade', rate: 1.4, gainDb: 3 }],
});
