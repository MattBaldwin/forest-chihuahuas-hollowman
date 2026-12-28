import GroundCoverType from '../../types/ground-cover';

/** Soft shade grass in loose tufts where a little light gets through. */
export default GroundCoverType.define({
  id: 'ground-cover.forest-grass',
  name: 'Woodland Grass',
  class: 'FOLIAGE',
  form: 'GRASS',
  size: [0.35, 0.7],
  color: '#35601c',
  colorAlt: '#4c7424',
  alive: true,
  wetland: 1.1,
});
