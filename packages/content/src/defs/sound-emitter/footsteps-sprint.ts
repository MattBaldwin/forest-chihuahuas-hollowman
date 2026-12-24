import SoundEmitterType from '../../types/sound-emitter';

/** Sprinting: faster, heavier steps. Agent's choice (#75). */
export default SoundEmitterType.define({
  id: 'sound-emitter.footsteps-sprint',
  anchor: { type: 'ENTITY', kind: 'PLAYER', movement: ['SPRINT'], surface: 'DRY' },
  layers: [{ sound: 'sound.footsteps-leaves', rate: 1.45, gainDb: 3 }],
});
