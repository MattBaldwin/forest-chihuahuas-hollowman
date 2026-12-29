import TreeSpeciesType from '../../types/tree-species';

/** Limbs fan upwards like fingers; nearly bare, a last few rust-brown leaves. */
export default TreeSpeciesType.define({
  id: 'tree-species.sugar-maple',
  name: 'Sugar Maple',
  kind: 'HARDWOOD',
  height: [15, 22],
  trunkRadius: 0.34,
  crown: {
    form: 'VASE',
    base: 0.38,
    width: 0.33,
    limbs: 7,
  },
  colors: {
    bark: '#2c2823',
    foliage: '#375a1e',
    leaves: '#4f2e1e',
  },
  leafShape: 'MAPLE',
  leafRetention: 0.08,
  wetland: 1.0,
  perches: [
    {
      at: [0.22, 0.68, 0.08],
      tags: ['crow'],
    },
    {
      at: [-0.19, 0.74, -0.14],
      tags: ['crow'],
    },
    {
      at: [0.04, 0.86, 0.22],
      tags: ['crow', 'glimpse'],
    },
  ],
});
