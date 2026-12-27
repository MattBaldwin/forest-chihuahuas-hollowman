import TreeSpeciesType from '../../types/tree-species';

/** Broad and low, with heavy limbs reaching sideways into the fog. Oaks keep a few brown leaves all winter. */
export default TreeSpeciesType.define({
  id: 'tree-species.red-oak',
  name: 'Northern Red Oak',
  kind: 'HARDWOOD',
  height: [16, 24],
  trunkRadius: 0.42,
  crown: {
    form: 'SPREADING',
    base: 0.3,
    width: 0.46,
    limbs: 6,
  },
  colors: {
    bark: '#2a241f',
    foliage: '#33491d',
    leaves: '#4a3220',
  },
  leafShape: 'OAK',
  leafRetention: 0.3,
  wetland: 0.7,
  perches: [
    {
      at: [0.34, 0.5, 0.06],
      tags: ['crow', 'glimpse'],
    },
    {
      at: [-0.26, 0.58, 0.24],
      tags: ['crow'],
    },
    {
      at: [0.05, 0.68, -0.32],
      tags: ['crow'],
    },
    {
      at: [-0.12, 0.82, -0.08],
      tags: ['crow'],
    },
  ],
});
