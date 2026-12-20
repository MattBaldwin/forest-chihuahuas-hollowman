import GroundCoverType from '../../types/ground-cover';

/** Brown reeds standing in the shallows. */
export default GroundCoverType.define({
  id: 'ground-cover.dead-reeds',
  name: 'Dead Reeds',
  class: 'FOLIAGE',
  form: 'GRASS',
  size: [0.8, 1.6],
  color: '#3c3a2a',
  colorAlt: '#4e4a36',
  wetland: 4,
});
