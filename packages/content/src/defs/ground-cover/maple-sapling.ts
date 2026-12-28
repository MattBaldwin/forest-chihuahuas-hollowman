import GroundCoverType from '../../types/ground-cover';

/** A young maple reaching for the light. */
export default GroundCoverType.define({
  id: 'ground-cover.maple-sapling',
  name: 'Maple Sapling',
  class: 'FOLIAGE',
  form: 'SAPLING',
  size: [1.2, 2.8],
  color: '#466a26',
  colorAlt: '#5c8030',
  alive: true,
  wetland: 0.8,
});
