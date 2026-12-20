import ZoneType from '../../types/zone';

/** Ring 5. Near-black, with cold glow motes: roots like ribs, the Hollowman's lair, no birdsong. */
export default ZoneType.define({
  id: 'zone.hollowheart',
  name: 'Hollowheart',
  ring: 5,
  innerRadius: 960,
  outerRadius: 1200,
  difficulty: 'EXTREME',
  lootTier: 'LEGENDARY',
  chihuahuaRarityWeights: { EPIC: 3, LEGENDARY: 1 },
  enemyTables: ['enemy-table.hollowheart'],
  ambience: ['audio/ambience/hollowheart'],
  palette: { ground: '#1e1c20', groundAlt: '#26222a', rock: '#322e33', water: '#0a090c' },
  atmosphere: {
    fogColor: '#1c1b20',
    fogDensity: 0.11,
    fogHeightFalloff: 0.2,
    fogBrightness: 0.35,
    cloudCover: 0.8,
    moonlight: 0.5,
  },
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
});
