import SoundEmitterType from '../../types/sound-emitter';

/** Every walking player crunches through the leaf litter. Agent's choice (#75). */
export default SoundEmitterType.define({
  id: 'sound-emitter.footsteps-walk',
  anchor: { type: 'ENTITY', kind: 'PLAYER', movement: ['WALK'], surface: 'DRY' },
  layers: [{ sound: 'sound.footsteps-leaves', rate: 1 }],
});
