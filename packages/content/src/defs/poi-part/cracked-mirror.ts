import PoiPartType from '../../types/poi-part';

/** A hand mirror propped against a rock, facing the treeline. */
export default PoiPartType.define({
  id: 'poi-part.cracked-mirror',
  name: 'Cracked Mirror',
  groups: ['hollowed-campsite', 'sunken-cabin', 'burned-church', 'collapsed-root-cellar'],
  slot: 'SCARE',
  placeholder: [
    { shape: 'ROCK', size: [0.6, 0.5, 0.42], at: [0, 0.18, -0.25], color: '#6a6a64' },
    {
      shape: 'BOX',
      size: [0.4, 0.56, 0.025],
      at: [0, 0.3, 0],
      color: '#4a3b2d',
      rotation: [-0.35, 0, 0.05],
      bevel: 0.01,
    },
    {
      shape: 'BOX',
      size: [0.33, 0.49, 0.012],
      at: [0, 0.305, 0.014],
      color: '#a9b2b4',
      rotation: [-0.35, 0, 0.05],
      bevel: 0.004,
    },
    {
      shape: 'CYLINDER',
      size: [0.007, 0.485, 0.007],
      at: [-0.015, 0.31, 0.022],
      color: '#161616',
      rotation: [-0.341, 0, -0.59],
    },
    {
      shape: 'CYLINDER',
      size: [0.006, 0.197, 0.006],
      at: [0.08, 0.255, 0.042],
      color: '#161616',
      rotation: [2.834, 0, -0.946],
    },
    {
      shape: 'CYLINDER',
      size: [0.006, 0.191, 0.006],
      at: [-0.085, 0.355, 0.005],
      color: '#161616',
      rotation: [-0.367, 0, 0.751],
    },
  ],
  hooks: [
    {
      tag: 'face-in-mirror',
      at: [0, 0.5, 0],
    },
  ],
});
