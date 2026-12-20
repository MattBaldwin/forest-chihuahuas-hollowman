import ZoneType from '../../types/zone';

/** Ring 2. Teal-grey fog over a needle floor: dense pines, an abandoned scout camp, the first hollowed campsites. */
export default ZoneType.define({
  id: 'zone.whispering-pines',
  name: 'Whispering Pines',
  ring: 2,
  innerRadius: 220,
  outerRadius: 460,
  difficulty: 'MEDIUM',
  lootTier: 'UNCOMMON',
  chihuahuaRarityWeights: { NORMAL: 3, UNCOMMON: 2 },
  enemyTables: ['enemy-table.whispering-pines'],
  ambience: ['audio/ambience/whispering-pines'],
  palette: { ground: '#3a2f22', groundAlt: '#2f3324', rock: '#4d4a44', water: '#16242a' },
  atmosphere: {
    fogColor: '#26343b',
    fogDensity: 0.05,
    fogHeightFalloff: 0.32,
    fogBrightness: 0.85,
    cloudCover: 0.55,
    moonlight: 0.9,
  },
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
});
