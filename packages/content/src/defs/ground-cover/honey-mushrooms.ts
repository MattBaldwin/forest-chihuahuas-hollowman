import GroundCoverType from '../../types/ground-cover';

/** A cluster of tawny caps feeding on something under the moss. */
export default GroundCoverType.define({
  id: 'ground-cover.honey-mushrooms',
  name: 'Honey Mushrooms',
  class: 'FOLIAGE',
  form: 'MUSHROOM',
  size: [0.14, 0.3],
  color: '#a8794a',
  colorAlt: '#d8c39a',
  alive: false,
  wetland: 1.5,
});
