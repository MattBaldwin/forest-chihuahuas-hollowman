import PoiPartType from '../../types/poi-part';

/** A pack dropped mid-stride, straps still buckled. */
export default PoiPartType.define({
  id: 'poi-part.dropped-pack',
  name: 'Dropped Pack',
  groups: [
    'hollowed-campsite',
    'trail-shelter',
    'abandoned-scout-camp',
    'deer-stand',
    'abandoned-car',
    'rotted-picnic-site',
  ],
  slot: 'LOOT',
  lootRolls: [1, 2],
  distance: [0.7, 1.0],
  placeholder: [
    {
      shape: 'BOX',
      size: [0.36, 0.5, 0.22],
      at: [0, 0.27, 0],
      color: '#5c6b3c',
      rotation: [-0.18, 0, 0.08],
      bevel: 0.07,
    },
    {
      shape: 'BOX',
      size: [0.28, 0.22, 0.1],
      at: [0, 0.19, 0.14],
      color: '#4b5832',
      rotation: [-0.18, 0, 0.08],
      bevel: 0.04,
    },
    {
      shape: 'BOX',
      size: [0.38, 0.13, 0.26],
      at: [-0.03, 0.5, -0.03],
      color: '#4b5832',
      rotation: [-0.18, 0, 0.08],
      bevel: 0.05,
    },
    {
      shape: 'CYLINDER',
      size: [0.018, 0.357, 0.018],
      at: [-0.1, 0.295, 0.165],
      color: '#2f2a22',
      rotation: [2.944, 0, -0.0],
    },
    {
      shape: 'CYLINDER',
      size: [0.018, 0.357, 0.018],
      at: [0.1, 0.295, 0.165],
      color: '#2f2a22',
      rotation: [2.944, 0, -0.0],
    },
    {
      shape: 'ARC',
      size: [0.4, 0.12, 0.03],
      at: [-0.1, 0.2, -0.17],
      color: '#2f2a22',
      rotation: [0, 0, 1.57],
    },
    {
      shape: 'ARC',
      size: [0.4, 0.12, 0.03],
      at: [0.1, 0.2, -0.17],
      color: '#2f2a22',
      rotation: [0, 0, 1.57],
    },
    {
      shape: 'CYLINDER',
      size: [0.13, 0.44, 0.13],
      at: [0, 0.62, -0.07],
      color: '#6e6a5a',
      rotation: [0, 0, 1.55],
    },
  ],
});
