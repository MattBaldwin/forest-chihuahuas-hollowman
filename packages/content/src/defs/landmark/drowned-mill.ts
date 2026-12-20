import LandmarkType from '../../types/landmark';

/** A water mill sunk into the flooded hollow, wheel still turning. A slot for a set-piece. */
export default LandmarkType.define({
  id: 'landmark.drowned-mill',
  name: 'Drowned Mill',
  zones: ['zone.drowned-hollow'],
  count: 1,
  radius: 18,
  band: [0.2, 0.8],
  setting: 'WATERSIDE',
  placeholder: [
    {
      shape: 'BOX',
      size: [7, 5, 6],
      at: [0, 2.0, 0],
      color: '#2a241e',
      rotation: [0, 0, 0.05],
    },
    {
      shape: 'WEDGE',
      size: [7.6, 2.4, 6.6],
      at: [0, 5.6, 0],
      color: '#1f1b17',
    },
    {
      shape: 'CYLINDER',
      size: [5, 0.8, 5],
      at: [4.2, 2.2, 0],
      color: '#2b2119',
      rotation: [0, 0, 1.5708],
    },
  ],
  blocker: {
    radius: 4,
    height: 6,
  },
  hooks: [
    {
      tag: 'mill-wheel-turns',
      at: [4.2, 2.2, 0],
    },
  ],
});
