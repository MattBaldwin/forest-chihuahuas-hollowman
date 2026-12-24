import PoiPartType from '../../types/poi-part';

/** A cooler on its side, lid gone, something dragged out of it. */
export default PoiPartType.define({
  id: 'poi-part.overturned-cooler',
  name: 'Overturned Cooler',
  groups: ['hollowed-campsite', 'rotted-picnic-site', 'abandoned-scout-camp', 'abandoned-car'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.42, 0.36, 0.62],
      at: [0, 0.2, 0],
      color: '#9a9a90',
      rotation: [0, 0, 1.571],
      bevel: 0.05,
    },
    { shape: 'BOX', size: [0.05, 0.38, 0.64], at: [0.2, 0.21, 0], color: '#5c4a3c', bevel: 0.02 },
    {
      shape: 'BOX',
      size: [0.4, 0.05, 0.64],
      at: [0.44, 0.05, 0.1],
      color: '#9a9a90',
      rotation: [0, 0.25, 0.1],
      bevel: 0.02,
    },
    {
      shape: 'CYLINDER',
      size: [0.025, 0.4, 0.025],
      at: [-0.02, 0.42, 0.0],
      color: '#7a7a76',
      rotation: [1.571, 0, -0.0],
    },
    { shape: 'MOUND', size: [0.7, 0.05, 0.6], at: [0.55, 0.015, 0.35], color: '#4a3527' },
    {
      shape: 'CYLINDER',
      size: [0.07, 0.12, 0.07],
      at: [0.72, 0.04, -0.2],
      color: '#8b8a82',
      rotation: [1.57, 0, 0.5],
    },
    {
      shape: 'CYLINDER',
      size: [0.07, 0.12, 0.07],
      at: [0.6, 0.04, 0.52],
      color: '#7a4a3c',
      rotation: [1.57, 0, 1.9],
    },
  ],
});
