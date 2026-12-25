import TreeSpeciesType from '../../types/tree-species';

/** Soft, wide and dark, with a nodding top. Likes cool, damp ravines. */
export default TreeSpeciesType.define({
  id: 'tree-species.eastern-hemlock',
  name: 'Eastern Hemlock',
  kind: 'CONIFER',
  height: [16, 24],
  trunkRadius: 0.35,
  crown: {
    form: 'DROOPING',
    base: 0.24,
    width: 0.26,
    limbs: 9,
  },
  colors: {
    bark: '#2b2420',
    foliage: '#2c451f',
  },
  leafRetention: 0,
  wetland: 1.4,
  perches: [
    {
      at: [0, 0.97, 0],
      tags: ['crow'],
    },
    {
      at: [0.19, 0.55, 0.05],
      tags: ['glimpse'],
    },
    {
      at: [-0.14, 0.68, 0.1],
      tags: ['crow'],
    },
  ],
});
