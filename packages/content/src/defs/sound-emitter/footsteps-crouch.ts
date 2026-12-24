import SoundEmitterType from '../../types/sound-emitter';

/** Crouching: slow, careful, quiet steps. Agent's choice (#75). */
export default SoundEmitterType.define({
  id: 'sound-emitter.footsteps-crouch',
  anchor: { type: 'ENTITY', kind: 'PLAYER', movement: ['CROUCH'], surface: 'DRY' },
  layers: [{ sound: 'sound.footsteps-leaves', rate: 0.7, gainDb: -9 }],
});
