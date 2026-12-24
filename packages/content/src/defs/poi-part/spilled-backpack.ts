import PoiPartType from '../../types/poi-part';

/** A pack torn open, its contents trailing into the leaves. */
export default PoiPartType.define({
  id: 'poi-part.spilled-backpack',
  name: 'Spilled Backpack',
  groups: ['hollowed-campsite', 'trail-shelter', 'abandoned-car', 'deer-stand'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.38, 0.2, 0.5],
      at: [0, 0.1, 0],
      color: '#7a5a33',
      rotation: [0, 0.2, 0],
      bevel: 0.07,
    },
    { shape: 'CRUMPLE', size: [0.36, 0.12, 0.3], at: [0.02, 0.05, 0.36], color: '#67491f' },
    {
      shape: 'CRUMPLE',
      size: [0.4, 0.12, 0.32],
      at: [0.36, 0.05, 0.3],
      color: '#6f7466',
      rotation: [0, 0.6, 0],
    },
    {
      shape: 'CYLINDER',
      size: [0.075, 0.2, 0.075],
      at: [-0.3, 0.04, 0.42],
      color: '#7a7a76',
      rotation: [1.57, 0, 0.8],
    },
    {
      shape: 'BOX',
      size: [0.13, 0.03, 0.18],
      at: [-0.2, 0.02, 0.6],
      color: '#6b5a44',
      rotation: [0, 0.5, 0],
      bevel: 0.006,
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 0.1, 0.08],
      at: [0.18, 0.04, 0.6],
      color: '#8a4a35',
      rotation: [1.57, 0, 0.3],
    },
  ],
});
