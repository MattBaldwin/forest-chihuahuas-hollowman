import SessionPresetType from '../../types/session-preset';

/**
 * Single player (bible: longer days, 25–35 nights, 8–12 hours): 30 days of about 17.75 min.
 * Agent's choice (#29); story chapters (a later issue) may end the game sooner or later.
 */
export default SessionPresetType.define({
  id: 'session-preset.single-player',
  mode: 'SINGLE_PLAYER',
  phaseSeconds: { DAY: 600, DUSK: 150, NIGHT: 270, DAWN: 45 },
  days: 30,
  // Playable build 1 (#393): a first Hollowed within about three minutes. The new look's walkable
  // ground reaches only ~70 m from camp, so the day's clear radius is the camp's own clearing.
  enemySpawns: { campClearRadius: 30, graceSeconds: 60 },
});
