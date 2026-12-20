import GroundCoverType from '../../types/ground-cover';

/** Ferns killed by frost, rust-brown and collapsing. */
export default GroundCoverType.define({
  id: 'ground-cover.dead-bracken',
  name: 'Dead Bracken',
  class: 'FOLIAGE',
  form: 'FERN',
  size: [0.6, 1.2],
  color: '#5a4030',
  colorAlt: '#6e5038',
  wetland: 1.3,
});
