import ZoneType from '../../types/zone';

/** Ring 4. Ash-grey fog and pale dead grass: a dead orchard, a burned church and ravines. */
export default ZoneType.define({
  id: 'zone.bone-orchard',
  name: 'The Bone Orchard',
  ring: 4,
  innerRadius: 710,
  outerRadius: 960,
  difficulty: 'VERY_HARD',
  lootTier: 'EPIC',
  chihuahuaRarityWeights: { RARE: 3, EPIC: 2 },
  enemyTables: ['enemy-table.bone-orchard'],
  ambience: ['audio/ambience/bone-orchard'],
  palette: { ground: '#5a5546', groundAlt: '#47443a', rock: '#6d6a63', water: '#12161a' },
  atmosphere: {
    fogColor: '#2e2a2a',
    fogDensity: 0.08,
    fogHeightFalloff: 0.3,
    fogBrightness: 0.8,
    cloudCover: 0.6,
    moonlight: 0.72,
  },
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
});
