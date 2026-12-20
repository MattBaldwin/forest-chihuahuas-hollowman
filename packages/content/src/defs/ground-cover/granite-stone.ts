import GroundCoverType from '../../types/ground-cover';

/** A loose stone, lichen on its shoulders. */
export default GroundCoverType.define({
  id: 'ground-cover.granite-stone',
  name: 'Granite Stone',
  class: 'ROCK',
  form: 'STONE',
  size: [0.4, 1.2],
  color: '#3e3d3a',
  colorAlt: '#4b4d44',
  wetland: 1,
});
