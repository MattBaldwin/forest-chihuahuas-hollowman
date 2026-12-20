import TreeSpeciesType from '../../types/tree-species';

/** A dead tree bleached grey, its top snapped off and a few stubs left. Crowds the drowned ground. */
export default TreeSpeciesType.define({
  id: 'tree-species.grey-snag',
  name: 'Weathered Snag',
  kind: 'SNAG',
  height: [8, 18],
  trunkRadius: 0.3,
  crown: {
    form: 'BROKEN',
    base: 0.4,
    width: 0.16,
    limbs: 3,
  },
  colors: {
    bark: '#5a5550',
  },
  leafRetention: 0,
  wetland: 2.5,
  perches: [
    {
      at: [0, 1, 0],
      tags: ['crow'],
    },
    {
      at: [0.14, 0.7, 0.02],
      tags: ['crow', 'glimpse'],
    },
    {
      at: [-0.1, 0.55, 0.06],
      tags: ['glimpse'],
    },
  ],
});
