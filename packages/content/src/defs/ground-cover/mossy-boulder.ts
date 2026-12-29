import GroundCoverType from '../../types/ground-cover';

/** A split boulder dropped by old ice; you can hide behind it, and so can they. */
export default GroundCoverType.define({
  id: 'ground-cover.mossy-boulder',
  name: 'Mossy Boulder',
  class: 'ROCK',
  form: 'BOULDER',
  size: [1.6, 3.4],
  color: '#8d8f86',
  colorAlt: '#5f7038',
  blocker: {
    radius: 1.3,
    height: 2.4,
  },
  wetland: 1,
});
