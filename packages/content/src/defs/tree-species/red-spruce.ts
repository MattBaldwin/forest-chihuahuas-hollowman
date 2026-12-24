import TreeSpeciesType from '../../types/tree-species';

/** A narrow, dense spire: the sharpest point against the night sky. */
export default TreeSpeciesType.define({
  id: 'tree-species.red-spruce',
  name: 'Red Spruce',
  kind: 'CONIFER',
  height: [15, 24],
  trunkRadius: 0.26,
  crown: {
    form: 'SPIRE',
    base: 0.12,
    width: 0.17,
    limbs: 11,
  },
  colors: {
    bark: '#2e2621',
    foliage: '#2a4424',
  },
  leafRetention: 0,
  wetland: 1.1,
  perches: [
    {
      at: [0, 1, 0],
      tags: ['crow'],
    },
    {
      at: [0.12, 0.6, 0],
      tags: ['glimpse'],
    },
  ],
});
