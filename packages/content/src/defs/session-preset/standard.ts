import SessionPresetType from '../../types/session-preset';

/** Standard (~2 h): the bible's targets, 8 days of 13.5 min, plus the final assault. */
export default SessionPresetType.define({
  id: 'session-preset.standard',
  mode: 'MULTIPLAYER',
  sessionLength: 'STANDARD',
  phaseSeconds: { DAY: 420, DUSK: 120, NIGHT: 240, DAWN: 30 },
  days: 8,
});
