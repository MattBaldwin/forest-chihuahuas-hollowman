import TreeSpeciesType from '../../types/tree-species';

/** Smooth grey bark like skin, and pale dead leaves that rattle on the twigs into winter. */
export default TreeSpeciesType.define({
  id: 'tree-species.american-beech',
  name: 'American Beech',
  kind: 'HARDWOOD',
  height: [14, 22],
  trunkRadius: 0.32,
  crown: {
    form: 'ROUND',
    base: 0.28,
    width: 0.38,
    limbs: 6,
  },
  colors: {
    bark: '#4a4a46',
    foliage: '#3f6322',
    leaves: '#6b5233',
  },
  leafShape: 'OVATE',
  leafRetention: 0.35,
  wetland: 1.0,
  perches: [
    {
      at: [0.3, 0.52, 0],
      tags: ['crow', 'glimpse'],
    },
    {
      at: [-0.2, 0.62, 0.22],
      tags: ['crow'],
    },
    {
      at: [0, 0.76, -0.28],
      tags: ['crow'],
    },
  ],
});
