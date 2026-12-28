import PoiPartType from '../../types/poi-part';

/** A hammock strung between two driven posts, swaying with a weight in it. */
export default PoiPartType.define({
  id: 'poi-part.swaying-hammock',
  name: 'Swaying Hammock',
  groups: ['hollowed-campsite', 'abandoned-scout-camp', 'deer-stand'],
  slot: 'SCARE',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.13, 1.853, 0.13],
      at: [0.015, 0.825, -1.715],
      color: '#4a3d31',
      rotation: [0.038, 0, 0.038],
    },
    {
      shape: 'CYLINDER',
      size: [0.12, 1.903, 0.12],
      at: [-0.01, 0.85, 1.715],
      color: '#4a3d31',
      rotation: [-0.037, 0, -0.042],
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 1.283, 0.06],
      at: [0.175, 0.6, -1.855],
      color: '#4a3d31',
      rotation: [0.237, 0, 0.276],
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 1.283, 0.06],
      at: [-0.175, 0.6, 1.855],
      color: '#4a3d31',
      rotation: [-0.237, 0, -0.276],
    },
    {
      shape: 'TARP',
      size: [1.0, 0.72, 2.3],
      at: [0, 0.9, 0],
      color: '#7f5546',
      rotation: [0, 0, 0.08],
    },
    {
      shape: 'CRUMPLE',
      size: [0.62, 0.36, 1.45],
      at: [0.02, 0.74, 0.05],
      color: '#5d4038',
      rotation: [0, 0, 0.08],
    },
    {
      shape: 'CLOTH',
      size: [0.5, 0.42, 0.1],
      at: [0.4, 0.66, 0.3],
      color: '#5d4038',
      rotation: [0, 1.4, 0.1],
    },
    {
      shape: 'CYLINDER',
      size: [0.018, 0.762, 0.018],
      at: [-0.21, 1.37, -1.39],
      color: '#8d8068',
      rotation: [1.992, 0, 0.584],
    },
    {
      shape: 'CYLINDER',
      size: [0.018, 0.755, 0.018],
      at: [0.21, 1.38, -1.39],
      color: '#8d8068',
      rotation: [1.963, 0, -0.59],
    },
    {
      shape: 'CYLINDER',
      size: [0.018, 0.762, 0.018],
      at: [-0.21, 1.37, 1.39],
      color: '#8d8068',
      rotation: [-1.992, 0, 0.584],
    },
    {
      shape: 'CYLINDER',
      size: [0.018, 0.755, 0.018],
      at: [0.21, 1.38, 1.39],
      color: '#8d8068',
      rotation: [-1.963, 0, -0.59],
    },
  ],
  hooks: [
    {
      tag: 'hammock-swings',
      at: [0, 1, 0],
    },
  ],
});
