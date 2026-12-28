import PoiPartType from '../../types/poi-part';

/** A hunter's stand on stilts, four metres up. Something watches from it at night. */
export default PoiPartType.define({
  id: 'poi-part.ladder-deer-stand',
  name: 'Ladder Deer Stand',
  groups: ['deer-stand'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 0.8,
    height: 4,
  },
  placeholder: [
    {
      shape: 'BOX',
      size: [1.2, 0.1, 1.2],
      at: [0, 4.0, 0],
      color: '#3a2c20',
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 4.0, 0.08],
      at: [-0.5, 2.0, -0.5],
      color: '#3a2c20',
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 4.0, 0.08],
      at: [-0.5, 2.0, 0.5],
      color: '#3a2c20',
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 4.0, 0.08],
      at: [0.5, 2.0, -0.5],
      color: '#3a2c20',
    },
    {
      shape: 'CYLINDER',
      size: [0.08, 4.0, 0.08],
      at: [0.5, 2.0, 0.5],
      color: '#3a2c20',
    },
    {
      shape: 'BOX',
      size: [1.12, 0.05, 0.05],
      at: [0, 0.8, 0.53],
      color: '#3a2c20',
    },
    {
      shape: 'BOX',
      size: [1.12, 0.05, 0.05],
      at: [0, 1.6, 0.53],
      color: '#3a2c20',
    },
    {
      shape: 'BOX',
      size: [1.12, 0.05, 0.05],
      at: [0, 2.4, 0.53],
      color: '#3a2c20',
    },
    {
      shape: 'BOX',
      size: [1.12, 0.05, 0.05],
      at: [0, 3.2, 0.53],
      color: '#3a2c20',
    },
    {
      shape: 'BOX',
      size: [1.2, 0.6, 0.05],
      at: [0, 4.35, -0.58],
      color: '#3a2c20',
    },
  ],
  hooks: [
    {
      tag: 'figure-in-deer-stand',
      at: [0, 4.6, 0],
    },
  ],
});
