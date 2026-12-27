import PoiPartType from '../../types/poi-part';

/** A green tarp strung between poles, sagging with rainwater. */
export default PoiPartType.define({
  id: 'poi-part.tarp-shelter',
  name: 'Sagging Tarp Shelter',
  groups: ['hollowed-campsite', 'abandoned-scout-camp'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  placeholder: [
    {
      shape: 'TARP',
      size: [3.1, 0.75, 3.1],
      at: [0, 1.32, 0],
      color: '#557468',
      rotation: [0.12, 0, 0.08],
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 1.671, 0.06],
      at: [-1.425, 0.785, -1.41],
      color: '#5b4a39',
      rotation: [-0.012, 0, -0.03],
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 1.401, 0.06],
      at: [-1.41, 0.65, 1.425],
      color: '#5b4a39',
      rotation: [-0.036, 0, -0.014],
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 1.873, 0.06],
      at: [1.45, 0.885, -1.42],
      color: '#5b4a39',
      rotation: [0.0, 0, 0.053],
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 1.632, 0.06],
      at: [1.38, 0.765, 1.43],
      color: '#5b4a39',
      rotation: [-0.037, 0, -0.025],
    },
    {
      shape: 'CYLINDER',
      size: [0.012, 1.825, 0.012],
      at: [-1.755, 0.79, -1.66],
      color: '#8d8068',
      rotation: [0.288, 0, -0.388],
    },
    {
      shape: 'CYLINDER',
      size: [0.012, 2.005, 0.012],
      at: [1.755, 0.89, -1.66],
      color: '#8d8068',
      rotation: [0.258, 0, 0.351],
    },
    {
      shape: 'CYLINDER',
      size: [0.012, 1.793, 0.012],
      at: [1.7, 0.77, 1.7],
      color: '#8d8068',
      rotation: [-0.363, 0, 0.341],
    },
    {
      shape: 'CRUMPLE',
      size: [1.7, 0.14, 1.2],
      at: [-0.3, 0.05, -0.4],
      color: '#5c4b42',
      rotation: [0, 0.4, 0],
    },
  ],
  hooks: [
    {
      tag: 'drip-turns-red',
      at: [0, 1.5, 0],
    },
  ],
});
