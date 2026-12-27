import GroundCoverType from '../../types/ground-cover';

/** Waist-high nettles crowding damp ground and the edges of clearings. */
export default GroundCoverType.define({
  id: 'ground-cover.wood-nettle',
  name: 'Wood Nettle',
  class: 'FOLIAGE',
  form: 'HERB',
  size: [0.5, 1.0],
  color: '#2d4f1e',
  colorAlt: '#3b5f22',
  leaf: 'SERRATED',
  alive: true,
  wetland: 1.8,
});
