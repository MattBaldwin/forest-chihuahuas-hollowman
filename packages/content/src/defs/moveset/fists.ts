import MovesetType from '../../types/moveset';

/** A player's bare fists (#310): quick and cheap, weak. */
export default MovesetType.define({
  id: 'moveset.fists',
  damageType: 'PHYSICAL',
  hitRadius: 0.25,
  light: {
    windupMs: 150,
    activeMs: 100,
    recoveryMs: 200,
    damageMultiplier: 1,
    staminaCost: 8,
    arcDegrees: 30,
    lungeMax: 0.8,
    leadMaxMs: 200,
    turnMaxDegrees: 60,
    motion: 'straight',
  },
  heavy: {
    windupMs: 400,
    activeMs: 100,
    recoveryMs: 350,
    damageMultiplier: 2.2,
    staminaCost: 18,
    arcDegrees: 20,
    hitStaggerMs: 250,
    lungeMax: 1.7,
    leadMaxMs: 300,
    turnMaxDegrees: 60,
  },
});
