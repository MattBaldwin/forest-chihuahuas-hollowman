import PoiPartType from '../../types/poi-part';

/** A plywood box on legs with a black slot of a window. */
export default PoiPartType.define({
  id: 'poi-part.box-blind',
  name: 'Box Blind',
  groups: ['deer-stand'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 1,
    height: 3.5,
  },
  placeholder: [
    {
      shape: 'BOX',
      size: [1.6, 1.5, 1.6],
      at: [0, 3.8, 0],
      color: '#2d2a22',
    },
    {
      shape: 'BOX',
      size: [1.4, 0.25, 0.05],
      at: [0, 4.1, 0.81],
      color: '#050505',
    },
    {
      shape: 'CYLINDER',
      size: [0.1, 3.1, 0.1],
      at: [-0.7, 1.55, -0.7],
      color: '#3a2c20',
    },
    {
      shape: 'CYLINDER',
      size: [0.1, 3.1, 0.1],
      at: [-0.7, 1.55, 0.7],
      color: '#3a2c20',
    },
    {
      shape: 'CYLINDER',
      size: [0.1, 3.1, 0.1],
      at: [0.7, 1.55, -0.7],
      color: '#3a2c20',
    },
    {
      shape: 'CYLINDER',
      size: [0.1, 3.1, 0.1],
      at: [0.7, 1.55, 0.7],
      color: '#3a2c20',
    },
  ],
  hooks: [
    {
      tag: 'eyes-in-blind-slot',
      at: [0, 4.1, 0.85],
    },
  ],
});
