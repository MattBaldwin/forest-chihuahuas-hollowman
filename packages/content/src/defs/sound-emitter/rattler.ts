import SoundEmitterType from '../../types/sound-emitter';

/**
 * Every Rattler rattles (#49), out to about 40 m in the dark: the pack is heard before it is
 * seen. Agent's choice: the range and level.
 */
export default SoundEmitterType.define({
  id: 'sound-emitter.rattler',
  anchor: { type: 'ENTITY', kind: 'ENEMY', enemy: 'enemy.rattler' },
  height: 0.3,
  // The nearest four: one pack, or the front of two, without a loop for every toy (#49).
  maxVoices: 4,
  layers: [{ sound: 'sound.rattle', fadeDistance: [0, 40], fadeWidth: 6, gainDb: -2 }],
});
