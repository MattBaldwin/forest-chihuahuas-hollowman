import GroundCoverType from '../../types/ground-cover';

/** A deep drift of fallen leaves. Loud underfoot. */
export default GroundCoverType.define({
  id: 'ground-cover.leaf-drift',
  name: 'Leaf Drift',
  class: 'FOLIAGE',
  form: 'LEAF_PILE',
  size: [1.2, 2.8],
  color: '#4a3322',
  colorAlt: '#5c4029',
  wetland: 0.8,
});
