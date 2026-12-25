import GroundCoverType from '../../types/ground-cover';

/** A loose stone, lichen on its shoulders. */
export default GroundCoverType.define({
  id: 'ground-cover.granite-stone',
  name: 'Granite Stone',
  class: 'ROCK',
  form: 'STONE',
  size: [0.4, 1.2],
  color: '#94928a',
  colorAlt: '#7d8270',
  wetland: 1,
});
