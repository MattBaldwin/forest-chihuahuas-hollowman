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
      shape: 'BOX',
      size: [3.0, 0.05, 3.0],
      at: [0, 1.55, 0],
      color: '#557468',
      rotation: [0.15, 0, 0.1],
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 1.6, 0.06],
      at: [-1.4, 0.8, -1.4],
      color: '#5f4b39',
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 1.6, 0.06],
      at: [-1.4, 0.8, 1.4],
      color: '#5f4b39',
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 1.6, 0.06],
      at: [1.4, 0.8, -1.4],
      color: '#5f4b39',
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 1.6, 0.06],
      at: [1.4, 0.8, 1.4],
      color: '#5f4b39',
    },
  ],
  hooks: [
    {
      tag: 'drip-turns-red',
      at: [0, 1.5, 0],
    },
  ],
});
