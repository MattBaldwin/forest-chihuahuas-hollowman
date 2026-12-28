import GroundCoverType from '../../types/ground-cover';

/** Low heart-shaped leaves in drifts under the hardwoods. */
export default GroundCoverType.define({
  id: 'ground-cover.broadleaf-herb',
  name: 'Wild Ginger',
  class: 'FOLIAGE',
  form: 'HERB',
  size: [0.3, 0.55],
  color: '#31561f',
  colorAlt: '#426a24',
  leaf: 'HEART',
  alive: true,
  wetland: 1,
});
