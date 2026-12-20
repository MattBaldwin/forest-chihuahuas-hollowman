import PresenceType from '../../types/presence';

/**
 * The Hollowman's presence (#137). Agent's choice of numbers: cold fog thickens within 6 m of
 * him, the insects stop within 18 m, and a fire gutters while he stands within 3 m of its
 * light's edge.
 */
export default PresenceType.define({
  id: 'presence.hollowman',
  radius: 18,
  innerRadius: 6,
  fogDensity: 0.12,
  fogRadius: 6,
  ambientSilence: 1,
  lightGutter: { depth: 0.45, hz: 1.6, band: 3 },
  loopSound: 'audio/creature/hollowman-breathing',
});
