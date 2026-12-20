import LandmarkType from '../../types/landmark';

/** A ranger fire lookout above the canopy. A slot for a set-piece: the one place you can see the rings from above. */
export default LandmarkType.define({
  id: 'landmark.fire-lookout-tower',
  name: 'Fire Lookout Tower',
  zones: ['zone.whispering-pines', 'zone.drowned-hollow'],
  count: 1,
  radius: 12,
  band: [0.3, 0.8],
  setting: 'DRY',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.25, 14, 0.25],
      at: [-2, 7, -2],
      color: '#3a3026',
      rotation: [-0.12, 0, 0.12],
    },
    {
      shape: 'CYLINDER',
      size: [0.25, 14, 0.25],
      at: [-2, 7, 2],
      color: '#3a3026',
      rotation: [0.12, 0, 0.12],
    },
    {
      shape: 'CYLINDER',
      size: [0.25, 14, 0.25],
      at: [2, 7, -2],
      color: '#3a3026',
      rotation: [-0.12, 0, -0.12],
    },
    {
      shape: 'CYLINDER',
      size: [0.25, 14, 0.25],
      at: [2, 7, 2],
      color: '#3a3026',
      rotation: [0.12, 0, -0.12],
    },
    {
      shape: 'BOX',
      size: [3.6, 2.2, 3.6],
      at: [0, 15.1, 0],
      color: '#2e2822',
    },
    {
      shape: 'WEDGE',
      size: [4.2, 1.2, 4.2],
      at: [0, 16.8, 0],
      color: '#1f1b17',
    },
  ],
  blocker: {
    radius: 2.6,
    height: 14,
  },
  hooks: [
    {
      tag: 'light-in-lookout',
      at: [0, 15.2, 0],
    },
  ],
});
