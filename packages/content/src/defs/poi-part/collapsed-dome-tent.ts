import PoiPartType from '../../types/poi-part';

/** A dome tent crushed flat from above, poles snapped. */
export default PoiPartType.define({
  id: 'poi-part.collapsed-dome-tent',
  name: 'Collapsed Dome Tent',
  groups: ['hollowed-campsite'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 1.2,
    height: 0.8,
  },
  placeholder: [
    { shape: 'CRUMPLE', size: [2.7, 0.85, 2.5], at: [0, 0.41, 0], color: '#4b746c' },
    {
      shape: 'CRUMPLE',
      size: [1.5, 0.4, 1.1],
      at: [0.75, 0.2, 1.05],
      color: '#5a7f74',
      rotation: [0, 0.5, 0],
    },
    {
      shape: 'CRUMPLE',
      size: [1.1, 0.16, 0.9],
      at: [-1.1, 0.07, 0.75],
      color: '#6e6a5a',
      rotation: [0, 0.3, 0],
    },
    {
      shape: 'ARC',
      size: [2.5, 1.05, 0.026],
      at: [-0.05, 0.46, -0.25],
      color: '#8c8c84',
      rotation: [-0.42, 0.5, 0.1],
    },
    {
      shape: 'ARC',
      size: [1.5, 0.95, 0.026],
      at: [0.62, 0.4, 0.35],
      color: '#8c8c84',
      rotation: [0.7, -0.6, -0.25],
    },
    {
      shape: 'CYLINDER',
      size: [0.024, 0.849, 0.024],
      at: [-1.025, 0.81, 0.375],
      color: '#8c8c84',
      rotation: [0.695, 0, 0.871],
    },
    {
      shape: 'CLOTH',
      size: [0.6, 0.5, 0.12],
      at: [-0.95, 0.72, 0.36],
      color: '#4b746c',
      rotation: [0.25, 0.9, 0],
    },
    {
      shape: 'CYLINDER',
      size: [0.022, 0.266, 0.022],
      at: [1.385, 0.025, 1.3],
      color: '#7a7a76',
      rotation: [-0.444, 0, 0.51],
    },
    {
      shape: 'CYLINDER',
      size: [0.022, 0.255, 0.022],
      at: [-1.44, 0.025, -1.16],
      color: '#7a7a76',
      rotation: [0.364, 0, -0.49],
    },
    {
      shape: 'CYLINDER',
      size: [0.012, 0.759, 0.012],
      at: [1.135, 0.21, 1.075],
      color: '#8d8068',
      rotation: [-1.116, 0, 0.85],
    },
    {
      shape: 'CYLINDER',
      size: [0.012, 0.721, 0.012],
      at: [-1.175, 0.22, -0.95],
      color: '#8d8068',
      rotation: [1.03, 0, -0.867],
    },
  ],
  hooks: [
    {
      tag: 'tent-flap-moves',
      at: [0, 0.5, 1.1],
    },
  ],
});
