import TreeSpeciesType from '../../types/tree-species';

/** Tall and ragged: a long bare trunk under wind-torn tufts of needles. The tallest silhouette in the forest. */
export default TreeSpeciesType.define({
  id: 'tree-species.white-pine',
  name: 'Eastern White Pine',
  kind: 'CONIFER',
  height: [22, 32],
  trunkRadius: 0.38,
  crown: {
    form: 'TUFTED',
    base: 0.55,
    width: 0.24,
    limbs: 6,
  },
  colors: {
    bark: '#2a231d',
    foliage: '#2f4a1e',
  },
  leafRetention: 0,
  wetland: 0.8,
  perches: [
    {
      at: [0.2, 0.74, 0.06],
      tags: ['crow'],
    },
    {
      at: [0, 1, 0],
      tags: ['crow'],
    },
    {
      at: [-0.17, 0.86, -0.1],
      tags: ['crow', 'glimpse'],
    },
  ],
});
