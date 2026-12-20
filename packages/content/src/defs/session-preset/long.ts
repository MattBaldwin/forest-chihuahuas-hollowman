import SessionPresetType from '../../types/session-preset';

/** Long (~3 h): 10 days of 17 min, plus the final assault. Agent's choice (#29). */
export default SessionPresetType.define({
  id: 'session-preset.long',
  mode: 'MULTIPLAYER',
  sessionLength: 'LONG',
  phaseSeconds: { DAY: 540, DUSK: 150, NIGHT: 300, DAWN: 30 },
  days: 10,
});
