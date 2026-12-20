import GroundCoverType from '../../types/ground-cover';

/** Pale, frost-killed grass in ragged tufts. */
export default GroundCoverType.define({
  id: 'ground-cover.dead-grass',
  name: 'Dead Grass',
  class: 'FOLIAGE',
  form: 'GRASS',
  size: [0.4, 0.8],
  color: '#7a7262',
  colorAlt: '#8a8170',
  wetland: 0.7,
});
