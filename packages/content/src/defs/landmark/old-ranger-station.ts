import LandmarkType from '../../types/landmark';

/** A boarded-up ranger station near the campground, its radio dead. A slot for a set-piece. */
export default LandmarkType.define({
  id: 'landmark.old-ranger-station',
  name: 'Old Ranger Station',
  zones: ['zone.campground-edge', 'zone.whispering-pines'],
  count: 1,
  radius: 12,
  band: [0.35, 0.85],
  setting: 'DRY',
  placeholder: [
    {
      shape: 'BOX',
      size: [6, 3, 5],
      at: [0, 1.5, 0],
      color: '#3a3328',
    },
    {
      shape: 'WEDGE',
      size: [6.6, 1.8, 5.6],
      at: [0, 3.9, 0],
      color: '#24201b',
    },
    {
      shape: 'BOX',
      size: [0.1, 6, 0.1],
      at: [3.6, 3, 2],
      color: '#55504a',
    },
  ],
  blocker: {
    radius: 3.6,
    height: 4,
  },
  hooks: [
    {
      tag: 'radio-crackles',
      at: [0, 1.2, 0],
    },
  ],
});
