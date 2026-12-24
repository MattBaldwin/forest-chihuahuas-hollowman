import PoiPartType from '../../types/poi-part';

/** A hammock strung between nothing, swaying with a weight in it. */
export default PoiPartType.define({
  id: 'poi-part.swaying-hammock',
  name: 'Swaying Hammock',
  groups: ['hollowed-campsite', 'abandoned-scout-camp', 'deer-stand'],
  slot: 'SCARE',
  placeholder: [
    // Canvas sagging under a weight, on ropes that run up to nothing.
    {
      shape: 'BOX',
      size: [0.44, 0.035, 0.334],
      at: [0, 1.015, -0.978],
      color: '#7f5546',
      rotation: [0.68, 0, 0.08],
    },
    {
      shape: 'BOX',
      size: [0.6, 0.035, 0.306],
      at: [0, 0.842, -0.733],
      color: '#7f5546',
      rotation: [0.545, 0, 0.08],
    },
    {
      shape: 'BOX',
      size: [0.71, 0.035, 0.284],
      at: [0, 0.719, -0.489],
      color: '#7f5546',
      rotation: [0.384, 0, 0.08],
    },
    {
      shape: 'BOX',
      size: [0.78, 0.035, 0.269],
      at: [0, 0.645, -0.244],
      color: '#7f5546',
      rotation: [0.199, 0, 0.08],
    },
    {
      shape: 'BOX',
      size: [0.8, 0.035, 0.264],
      at: [0, 0.62, 0.0],
      color: '#7f5546',
      rotation: [-0.0, 0, 0.08],
    },
    {
      shape: 'BOX',
      size: [0.78, 0.035, 0.269],
      at: [0, 0.645, 0.244],
      color: '#7f5546',
      rotation: [-0.199, 0, 0.08],
    },
    {
      shape: 'BOX',
      size: [0.71, 0.035, 0.284],
      at: [0, 0.719, 0.489],
      color: '#7f5546',
      rotation: [-0.384, 0, 0.08],
    },
    {
      shape: 'BOX',
      size: [0.6, 0.035, 0.306],
      at: [0, 0.842, 0.733],
      color: '#7f5546',
      rotation: [-0.545, 0, 0.08],
    },
    {
      shape: 'BOX',
      size: [0.44, 0.035, 0.334],
      at: [0, 1.015, 0.978],
      color: '#7f5546',
      rotation: [-0.68, 0, 0.08],
    },
    {
      shape: 'SPHERE',
      size: [0.42, 0.3, 1.25],
      at: [0.02, 0.74, 0],
      color: '#5d4038',
      rotation: [0, 0, 0.08],
    },
    {
      shape: 'CYLINDER',
      size: [0.025, 0.95, 0.025],
      at: [0, 1.4, -1.45],
      color: '#8d8068',
      rotation: [-0.86, 0, 0],
    },
    {
      shape: 'CYLINDER',
      size: [0.025, 0.95, 0.025],
      at: [0, 1.4, 1.45],
      color: '#8d8068',
      rotation: [0.86, 0, 0],
    },
  ],
  hooks: [
    {
      tag: 'hammock-swings',
      at: [0, 1, 0],
    },
  ],
});
