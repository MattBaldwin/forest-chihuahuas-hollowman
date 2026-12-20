/**
 * A frozen copy of the zone content at the time of writing. Golden-fingerprint and cross-engine
 * tests use it so that tuning the real zones in `@fch/content` does not break them.
 */
import type { ZoneSpec } from '../src/types';

const ZONES: ZoneSpec[] = [
  {
    id: 'zone.bone-orchard',
    ring: 4,
    innerRadius: 710,
    outerRadius: 960,
    difficulty: 'VERY_HARD',
    lootTier: 'EPIC',
    terrain: {
      relief: 12,
      roughness: 0.55,
      featureDensity: 12,
      featureMix: { STREAM: 2, GULLY: 4, RIDGE: 3, OUTCROP: 2, BOG: 1, DEADFALL: 2 },
      water: {
        channelHalfWidth: [2, 4],
        shallowDepth: [0.3, 0.55],
        deepDepth: [1.4, 2.2],
        deepFraction: 0.4,
      },
      gullyDepth: [4, 9],
      ridgeHeight: [6, 12],
      outcropHeight: [4, 8],
    },
  },
  {
    id: 'zone.campground-edge',
    ring: 1,
    innerRadius: 0,
    outerRadius: 220,
    difficulty: 'EASY',
    lootTier: 'NORMAL',
    terrain: {
      relief: 4,
      roughness: 0.2,
      featureDensity: 10,
      featureMix: { STREAM: 3, GULLY: 1, RIDGE: 1, OUTCROP: 2, BOG: 1, DEADFALL: 2 },
      water: {
        channelHalfWidth: [1.5, 2.5],
        shallowDepth: [0.25, 0.45],
        deepDepth: [1, 1.3],
        deepFraction: 0.15,
      },
      gullyDepth: [1.5, 3],
      ridgeHeight: [3, 5],
      outcropHeight: [2, 4],
    },
  },
  {
    id: 'zone.drowned-hollow',
    ring: 3,
    innerRadius: 460,
    outerRadius: 710,
    difficulty: 'HARD',
    lootTier: 'RARE',
    terrain: {
      relief: 6,
      roughness: 0.3,
      featureDensity: 14,
      featureMix: { STREAM: 4, GULLY: 1, RIDGE: 1, OUTCROP: 1, BOG: 4, DEADFALL: 2 },
      water: {
        channelHalfWidth: [3.5, 6],
        shallowDepth: [0.35, 0.6],
        deepDepth: [1.6, 2.4],
        deepFraction: 0.5,
      },
      gullyDepth: [2, 5],
      ridgeHeight: [3, 6],
      outcropHeight: [2, 5],
    },
  },
  {
    id: 'zone.hollowheart',
    ring: 5,
    innerRadius: 960,
    outerRadius: 1200,
    difficulty: 'EXTREME',
    lootTier: 'LEGENDARY',
    terrain: {
      relief: 16,
      roughness: 0.7,
      featureDensity: 10,
      featureMix: { STREAM: 1, GULLY: 3, RIDGE: 3, OUTCROP: 3, BOG: 2, DEADFALL: 3 },
      water: {
        channelHalfWidth: [2, 4],
        shallowDepth: [0.35, 0.6],
        deepDepth: [1.6, 2.6],
        deepFraction: 0.5,
      },
      gullyDepth: [5, 10],
      ridgeHeight: [8, 14],
      outcropHeight: [5, 10],
    },
  },
  {
    id: 'zone.whispering-pines',
    ring: 2,
    innerRadius: 220,
    outerRadius: 460,
    difficulty: 'MEDIUM',
    lootTier: 'UNCOMMON',
    terrain: {
      relief: 8,
      roughness: 0.35,
      featureDensity: 12,
      featureMix: { STREAM: 2, GULLY: 2, RIDGE: 2, OUTCROP: 2, BOG: 1, DEADFALL: 3 },
      water: {
        channelHalfWidth: [2, 3.5],
        shallowDepth: [0.3, 0.5],
        deepDepth: [1.2, 1.6],
        deepFraction: 0.3,
      },
      gullyDepth: [2, 5],
      ridgeHeight: [4, 8],
      outcropHeight: [3, 6],
    },
  },
];

export const FIXTURE_ZONES: readonly ZoneSpec[] = [...ZONES].sort((a, b) => a.ring - b.ring);
