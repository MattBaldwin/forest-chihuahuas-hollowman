import GroundCoverType from '../../types/ground-cover';

/** A dead limb on the forest floor. */
export default GroundCoverType.define({
  id: 'ground-cover.fallen-branch',
  name: 'Fallen Branch',
  class: 'FOLIAGE',
  form: 'BRANCH',
  size: [1.5, 3.5],
  color: '#2a2119',
  wetland: 1,
});
