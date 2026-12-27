import CampfireType from '../../types/campfire';

/**
 * The camp fire (#52). Tier 1 is the battered tent's small fire (bible: "Fuel burns fast; a dead
 * fire leaves the camp open"): ten minutes of fuel at most, starting half full, so a group that
 * forgets it at dusk sits in the dark by midnight. A load of wood is two minutes. Later tiers come
 * with #53. Every number is agent's choice for the balance pass.
 */
export default CampfireType.define({
  id: 'campfire.camp',
  light: 'light.campfire',
  // Playable build 1 (#393): lit and nearly full at the start, it lasts untouched to about a minute
  // after dark (day 600 s + dusk 150 s), shrinking from half-way; a wood (120) is ~185 s more.
  tiers: [{ tier: 1, fullRadius: 12, fuelMax: 700, burnPerSecond: 0.65 }],
  startShare: 0.75,
  fullAtShare: 0.5,
  emberShare: 0.3,
  growPerSecond: 2,
  safeLevel: 0.3,
  reach: 2,
  ringRadius: 0.9,
  syncEverySeconds: 1,
});
