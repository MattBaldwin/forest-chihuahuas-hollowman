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
      size: [0.4, 0.55, 0.25],
      at: [0, 0.2, 0],
      color: '#7a5a33',
      rotation: [1.0, 0.2, 0],
    },
    {
      shape: 'SPHERE',
      size: [0.12, 0.1, 0.12],
      at: [0.3, 0.05, 0.3],
      color: '#55504a',
    },
    {
      shape: 'BOX',
      size: [0.18, 0.05, 0.12],
      at: [-0.25, 0.03, 0.4],
      color: '#6b5a44',
    },
  ],
});
