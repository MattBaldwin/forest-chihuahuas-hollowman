import TreeSpeciesType from '../../types/tree-species';

/** Slender and pale: white bark that catches the flashlight like a figure between the trees. */
export default TreeSpeciesType.define({
  id: 'tree-species.paper-birch',
  name: 'Paper Birch',
  kind: 'HARDWOOD',
  height: [12, 18],
  trunkRadius: 0.17,
  crown: {
    form: 'UPRIGHT',
    base: 0.42,
    width: 0.2,
    limbs: 5,
  },
  colors: {
    bark: '#9c9a92',
    foliage: '#4a7029',
    leaves: '#5c4a2e',
  },
  leafShape: 'OVATE',
  leafRetention: 0.05,
  wetland: 1.2,
  perches: [
    {
      at: [0.15, 0.7, 0.05],
      tags: ['crow'],
    },
    {
      at: [-0.1, 0.8, -0.1],
      tags: ['crow'],
    },
  ],
});
