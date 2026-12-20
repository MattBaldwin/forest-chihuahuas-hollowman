import SessionPresetType from '../../types/session-preset';

/** Short (~75 min): 6 days of 10 min, plus the final assault. Agent's choice (#29). */
export default SessionPresetType.define({
  id: 'session-preset.short',
  mode: 'MULTIPLAYER',
  sessionLength: 'SHORT',
  phaseSeconds: { DAY: 300, DUSK: 90, NIGHT: 180, DAWN: 30 },
  days: 6,
});
