import DeathRulesType from '../../types/death-rules';

/**
 * Downed and death (#42). The rules are the owner's (2026-12-24): revived, you keep everything;
 * bled out, you respawn at camp and your gear stays where you fell, in one pack you can go back
 * for. The numbers are the agent's choice, tunable in the balance pass: 40 s is long enough to
 * fight through to a friend, 8 s alone is a beat to read the screen before waking at camp.
 * Someone who does nothing must not be put down again and again (#394): whoever did it leaves, and
 * 45 s is time to find a weapon.
 */
export default DeathRulesType.define({
  id: 'death-rules.player',
  bleedOutSeconds: 40,
  aloneBleedOutSeconds: 8,
  hitSeconds: 5,
  wipeSeconds: 3,
  reviveSeconds: 3,
  reviveHealthShare: 0.35,
  respawnHealthShare: 1,
  peaceSeconds: 45,
  winnersLeave: true,
  loss: 'DROPPED',
  shareAtDawn: true,
  // A new game starts with no items, only the flashlight; a respawn gets the same: the sim gives
  // back a full flashlight through the code that starts every player (#42).
  respawnKit: [],
});
