import PoiPartType from '../../types/poi-part';

/** Slumped as if resting, hands open, chest an empty cavity of dead leaves. */
export default PoiPartType.define({
  id: 'poi-part.hollowed-figure-seated',
  name: 'Seated Hollowed Figure',
  groups: ['hollowed-campsite', 'trail-shelter', 'rotted-picnic-site'],
  slot: 'OCCUPANT',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.42, 0.7, 0.32],
      at: [0, 0.55, 0],
      color: '#3a3530',
      rotation: [-0.3, 0, 0],
    },
    {
      shape: 'SPHERE',
      size: [0.24, 0.27, 0.24],
      at: [0, 1.0, -0.15],
      color: '#7f7366',
    },
    {
      shape: 'BOX',
      size: [0.36, 0.15, 0.8],
      at: [0, 0.1, 0.4],
      color: '#2c2a28',
    },
    {
      shape: 'SPHERE',
      size: [0.26, 0.3, 0.12],
      at: [0, 0.6, 0.15],
      color: '#050505',
    },
  ],
  hooks: [
    {
      tag: 'head-turns',
      at: [0, 1.0, -0.15],
    },
  ],
});
