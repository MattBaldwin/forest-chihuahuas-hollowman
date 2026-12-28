import PoiPartType from '../../types/poi-part';

/** A canvas A-frame slashed open down one side. */
export default PoiPartType.define({
  id: 'poi-part.torn-a-frame-tent',
  name: 'Torn A-Frame Tent',
  groups: ['hollowed-campsite', 'abandoned-scout-camp'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 1.1,
    height: 1.2,
  },
  placeholder: [
    {
      shape: 'TARP',
      size: [1.52, 0.16, 2.5],
      at: [-0.45, 0.56, 0],
      color: '#8d6a42',
      rotation: [0, 0, 0.927],
    },
    {
      shape: 'TARP',
      size: [1.1, 0.2, 1.5],
      at: [0.62, 0.36, -0.45],
      color: '#80603c',
      rotation: [0, 0, -0.62],
    },
    {
      shape: 'CRUMPLE',
      size: [1.3, 0.3, 1.5],
      at: [0.65, 0.13, 0.55],
      color: '#80603c',
      rotation: [0, 0.3, 0],
    },
    {
      shape: 'CLOTH',
      size: [0.95, 1.0, 0.14],
      at: [-0.42, 0.62, 1.2],
      color: '#7a5b39',
      rotation: [0, 0.25, 0.12],
    },
    { shape: 'CRUMPLE', size: [1.5, 0.12, 2.1], at: [-0.15, 0.05, 0], color: '#4d4a42' },
    {
      shape: 'CYLINDER',
      size: [0.045, 2.671, 0.045],
      at: [-0.02, 1.21, -0.015],
      color: '#5b4a39',
      rotation: [1.593, 0, -0.0],
    },
    {
      shape: 'CYLINDER',
      size: [0.045, 1.471, 0.045],
      at: [-0.22, 0.68, -1.27],
      color: '#5b4a39',
      rotation: [0.015, 0, -0.391],
    },
    {
      shape: 'CYLINDER',
      size: [0.045, 1.471, 0.045],
      at: [0.22, 0.68, -1.27],
      color: '#5b4a39',
      rotation: [0.015, 0, 0.391],
    },
    {
      shape: 'CYLINDER',
      size: [0.045, 1.416, 0.045],
      at: [-0.22, 0.65, 1.25],
      color: '#5b4a39',
      rotation: [-0.015, 0, -0.407],
    },
    {
      shape: 'CYLINDER',
      size: [0.045, 1.429, 0.045],
      at: [0.31, 0.64, 1.17],
      color: '#5b4a39',
      rotation: [0.109, 0, 0.449],
    },
    {
      shape: 'CYLINDER',
      size: [0.012, 0.474, 0.012],
      at: [-1.125, 0.005, -1.15],
      color: '#8d8068',
      rotation: [0.738, 0, -1.252],
    },
    {
      shape: 'CYLINDER',
      size: [0.024, 0.242, 0.024],
      at: [-1.34, 0.03, -1.21],
      color: '#7a7a76',
      rotation: [0.266, 0, -0.337],
    },
    {
      shape: 'CYLINDER',
      size: [0.012, 0.474, 0.012],
      at: [-1.125, 0.005, 1.15],
      color: '#8d8068',
      rotation: [-0.738, 0, -1.252],
    },
    {
      shape: 'CYLINDER',
      size: [0.024, 0.242, 0.024],
      at: [-1.34, 0.03, 1.21],
      color: '#7a7a76',
      rotation: [-0.266, 0, -0.337],
    },
  ],
  hooks: [
    {
      tag: 'shape-inside-tent',
      at: [0, 0.6, 0],
    },
  ],
});
