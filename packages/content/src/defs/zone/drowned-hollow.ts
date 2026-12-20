import ZoneType from '../../types/zone';

/** Ring 3. Green-grey fog over black water: flooded marsh, sunken cabins, deep fords and bogs. */
export default ZoneType.define({
  id: 'zone.drowned-hollow',
  name: 'Drowned Hollow',
  ring: 3,
  innerRadius: 460,
  outerRadius: 710,
  difficulty: 'HARD',
  lootTier: 'RARE',
  chihuahuaRarityWeights: { UNCOMMON: 3, RARE: 2 },
  enemyTables: ['enemy-table.drowned-hollow'],
  ambience: ['audio/ambience/drowned-hollow'],
  palette: { ground: '#263026', groundAlt: '#1f2a22', rock: '#3e443d', water: '#0b1210' },
  atmosphere: {
    fogColor: '#24302b',
    fogDensity: 0.065,
    fogHeightFalloff: 0.45,
    fogBrightness: 0.75,
    cloudCover: 0.65,
    moonlight: 0.8,
  },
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
});
