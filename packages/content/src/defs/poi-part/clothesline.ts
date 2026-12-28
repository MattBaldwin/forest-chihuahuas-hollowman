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
      size: [0.08, 1.952, 0.08],
      at: [-1.46, 0.875, 0.01],
      color: '#5b4a39',
      rotation: [0.01, 0, 0.041],
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 1.903, 0.08],
      at: [1.45, 0.85, -0.015],
      color: '#5b4a39',
      rotation: [-0.016, 0, -0.053],
    },
    {
      shape: 'CYLINDER',
      size: [0.012, 1.0, 0.012],
      at: [-0.995, 1.69, 0.0],
      color: '#8d8068',
      rotation: [3.142, 0, -1.43],
    },
    {
      shape: 'CYLINDER',
      size: [0.012, 1.05, 0.012],
      at: [0.025, 1.61, 0.0],
      color: '#8d8068',
      rotation: [3.142, 0, -1.552],
    },
    {
      shape: 'CYLINDER',
      size: [0.012, 0.948, 0.012],
      at: [1.02, 1.66, 0.0],
      color: '#8d8068',
      rotation: [0.0, 0, -1.444],
    },
    { shape: 'CLOTH', size: [0.62, 0.85, 0.16], at: [-0.72, 1.23, 0], color: '#7a4a3c' },
    {
      shape: 'CLOTH',
      size: [0.5, 0.62, 0.14],
      at: [0.12, 1.3, 0.0],
      color: '#6f7466',
      rotation: [0, 0, -0.03],
    },
    { shape: 'CLOTH', size: [0.34, 1.05, 0.12], at: [0.85, 1.12, 0], color: '#46505a' },
    {
      shape: 'CRUMPLE',
      size: [0.6, 0.16, 0.5],
      at: [0.3, 0.06, 0.45],
      color: '#7a4a3c',
      rotation: [0, 0.7, 0],
    },
  ],
  hooks: [
    {
      tag: 'shirt-shaped-like-someone',
      at: [0, 1.4, 0],
    },
  ],
});
