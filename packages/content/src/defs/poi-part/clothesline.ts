import PoiPartType from '../../types/poi-part';

/** Washing still pegged out, grey with weeks of rain. */
export default PoiPartType.define({
  id: 'poi-part.clothesline',
  name: 'Clothesline',
  groups: ['hollowed-campsite', 'abandoned-scout-camp'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.06, 1.8, 0.06],
      at: [-1.5, 0.9, 0],
      color: '#5f4b39',
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 1.8, 0.06],
      at: [1.5, 0.9, 0],
      color: '#5f4b39',
    },
    {
      shape: 'BOX',
      size: [3.0, 0.02, 0.02],
      at: [0, 1.75, 0],
      color: '#a39b89',
    },
    {
      shape: 'BOX',
      size: [0.5, 0.7, 0.02],
      at: [-0.6, 1.35, 0],
      color: '#7d4438',
    },
    {
      shape: 'BOX',
      size: [0.4, 0.6, 0.02],
      at: [0.5, 1.4, 0],
      color: '#596d80',
    },
  ],
  hooks: [
    {
      tag: 'shirt-shaped-like-someone',
      at: [0, 1.4, 0],
    },
  ],
});
