import GroundCoverType from '../../types/ground-cover';

/** A leafless thicket of twigs that snags clothing. */
export default GroundCoverType.define({
  id: 'ground-cover.bare-shrub',
  name: 'Bare Shrub',
  class: 'FOLIAGE',
  form: 'SHRUB',
  size: [0.8, 1.8],
  color: '#2a221c',
  wetland: 1,
});
