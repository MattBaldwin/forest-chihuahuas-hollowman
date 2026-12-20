import ZoneType from '../../types/zone';

/** Ring 1. Blue-grey fog and mossy ground: rotted picnic tables, trail markers and shallow streams. */
export default ZoneType.define({
  id: 'zone.campground-edge',
  name: 'Campground Edge',
  ring: 1,
  innerRadius: 0,
  outerRadius: 220,
  difficulty: 'EASY',
  lootTier: 'NORMAL',
  chihuahuaRarityWeights: { NORMAL: 1 },
  enemyTables: ['enemy-table.campground-edge'],
  ambience: ['audio/ambience/campground-edge'],
  palette: { ground: '#2a3324', groundAlt: '#353d2b', rock: '#4a4c48', water: '#1a2a30' },
  atmosphere: {
    fogColor: '#2b3a45',
    fogDensity: 0.04,
    fogHeightFalloff: 0.3,
    fogBrightness: 1,
    cloudCover: 0.45,
    moonlight: 1,
  },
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
});
