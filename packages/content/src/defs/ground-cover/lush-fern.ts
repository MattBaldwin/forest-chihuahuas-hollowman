import GroundCoverType from '../../types/ground-cover';

/** Knee-high wood fern in full late-summer green: the forest floor of the living rings. */
export default GroundCoverType.define({
  id: 'ground-cover.lush-fern',
  name: 'Wood Fern',
  class: 'FOLIAGE',
  form: 'FERN',
  size: [0.7, 1.4],
  color: '#2c5218',
  colorAlt: '#3f6a20',
  alive: true,
  wetland: 1.4,
});
