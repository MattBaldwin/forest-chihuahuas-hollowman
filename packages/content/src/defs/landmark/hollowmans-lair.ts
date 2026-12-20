import LandmarkType from '../../types/landmark';

/** Roots like ribs around a dead giant: the heart of the forest, where the Hollowman is fought. A slot for the boss arena set-piece. */
export default LandmarkType.define({
  id: 'landmark.hollowmans-lair',
  name: "The Hollowman's Lair",
  zones: ['zone.hollowheart'],
  count: 1,
  radius: 42,
  band: [0.45, 0.85],
  setting: 'DRY',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [2.4, 14, 2.4],
      at: [0, 7, 0],
      color: '#141214',
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 16, 0.7],
      at: [8.0, 5, 0.0],
      color: '#1a1714',
      rotation: [0.0, 0, -0.7],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 16, 0.7],
      at: [5.659, 5, 5.655],
      color: '#1a1714',
      rotation: [0.4948, 0, -0.4952],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 16, 0.7],
      at: [0.006, 5, 8.0],
      color: '#1a1714',
      rotation: [0.7, 0, -0.0006],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 16, 0.7],
      at: [-5.65, 5, 5.664],
      color: '#1a1714',
      rotation: [0.4956, 0, 0.4944],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 16, 0.7],
      at: [-8.0, 5, 0.013],
      color: '#1a1714',
      rotation: [0.0011, 0, 0.7],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 16, 0.7],
      at: [-5.668, 5, -5.646],
      color: '#1a1714',
      rotation: [-0.494, 0, 0.496],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 16, 0.7],
      at: [-0.019, 5, -8.0],
      color: '#1a1714',
      rotation: [-0.7, 0, 0.0017],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 16, 0.7],
      at: [5.641, 5, -5.673],
      color: '#1a1714',
      rotation: [-0.4964, 0, -0.4936],
    },
  ],
  blocker: {
    radius: 1.6,
    height: 14,
  },
  hooks: [
    {
      tag: 'lair-heart',
      at: [0, 1, 0],
    },
    {
      tag: 'lair-entrance',
      at: [0, 0, 16],
    },
  ],
});
