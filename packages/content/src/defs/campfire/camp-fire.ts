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
  // Playable build 1 (#393, supervisor's numbers): it starts with 1040 fuel, 800 s, lasting
  // untouched to about a minute after dark (day 600 s + dusk 150 s). It holds 1400, so there is room
  // for three wood (120 each, ~92 s) whenever they are fed: start + 3 wood is 1077 s, past dawn at
  // 1020 s. The light shrinks below 520 fuel (400 s left), as it did when it held 1040 and shrank
  // from half-way. Two deadfalls by camp give 4 to 8 wood.
  tiers: [{ tier: 1, fullRadius: 12, fuelMax: 1400, burnPerSecond: 1.3 }],
  startShare: 1040 / 1400,
  fullAtShare: 520 / 1400,
  emberShare: 0.3,
  growPerSecond: 2,
  safeLevel: 0.3,
  reach: 2,
  ringRadius: 0.9,
  breathSeconds: 13,
  aloneSeconds: 25,
  embersSeconds: 30,
  syncEverySeconds: 1,
});
