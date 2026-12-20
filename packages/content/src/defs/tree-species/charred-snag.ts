import TreeSpeciesType from '../../types/tree-species';

/** A fire-blackened trunk, split and hollow. Old burns scar the Bone Orchard and Hollowheart. */
export default TreeSpeciesType.define({
  id: 'tree-species.charred-snag',
  name: 'Charred Snag',
  kind: 'SNAG',
  height: [6, 14],
  trunkRadius: 0.28,
  crown: {
    form: 'BROKEN',
    base: 0.45,
    width: 0.14,
    limbs: 3,
  },
  colors: {
    bark: '#151312',
  },
  leafRetention: 0,
  wetland: 0.6,
  perches: [
    {
      at: [0, 1, 0],
      tags: ['crow'],
    },
    {
      at: [0.12, 0.68, 0],
      tags: ['crow', 'glimpse'],
    },
  ],
});
