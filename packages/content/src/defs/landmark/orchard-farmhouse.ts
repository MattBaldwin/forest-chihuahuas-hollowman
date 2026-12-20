import LandmarkType from '../../types/landmark';

/** The farmhouse at the heart of the dead orchard. A slot for a set-piece. */
export default LandmarkType.define({
  id: 'landmark.orchard-farmhouse',
  name: 'Orchard Farmhouse',
  zones: ['zone.bone-orchard'],
  count: 1,
  radius: 22,
  band: [0.2, 0.7],
  setting: 'DRY',
  placeholder: [
    {
      shape: 'BOX',
      size: [9, 4.5, 7],
      at: [0, 2.25, 0],
      color: '#2b2723',
    },
    {
      shape: 'WEDGE',
      size: [9.6, 3, 7.6],
      at: [0, 6, 0],
      color: '#1a1715',
      rotation: [0, 0, 0.06],
    },
    {
      shape: 'BOX',
      size: [1.2, 1.6, 0.05],
      at: [2, 2.6, 3.52],
      color: '#050505',
    },
    {
      shape: 'BOX',
      size: [1.2, 1.6, 0.05],
      at: [-2, 2.6, 3.52],
      color: '#050505',
    },
  ],
  blocker: {
    radius: 5,
    height: 7,
  },
  hooks: [
    {
      tag: 'figure-at-farmhouse-window',
      at: [2, 2.6, 3.55],
    },
  ],
});
