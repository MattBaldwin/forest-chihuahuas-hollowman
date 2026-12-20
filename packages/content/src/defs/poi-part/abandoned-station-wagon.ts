import PoiPartType from '../../types/poi-part';

/** A station wagon nosed into a tree, keys in the ignition, windows fogged from inside. */
export default PoiPartType.define({
  id: 'poi-part.abandoned-station-wagon',
  name: 'Abandoned Station Wagon',
  groups: ['abandoned-car'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 2.2,
    height: 1.9,
  },
  placeholder: [
    {
      shape: 'BOX',
      size: [1.9, 0.9, 4.8],
      at: [0, 0.75, 0],
      color: '#4a4238',
    },
    {
      shape: 'BOX',
      size: [1.8, 0.6, 3.0],
      at: [0, 1.45, -0.5],
      color: '#4a4238',
    },
    {
      shape: 'BOX',
      size: [1.7, 0.5, 0.05],
      at: [0, 1.45, 1.0],
      color: '#0e1214',
      rotation: [0.4, 0, 0],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 0.28, 0.7],
      at: [-0.9, 0.35, -1.5],
      color: '#151414',
      rotation: [0, 0, 1.5708],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 0.28, 0.7],
      at: [-0.9, 0.35, 1.5],
      color: '#151414',
      rotation: [0, 0, 1.5708],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 0.28, 0.7],
      at: [0.9, 0.35, -1.5],
      color: '#151414',
      rotation: [0, 0, 1.5708],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 0.28, 0.7],
      at: [0.9, 0.35, 1.5],
      color: '#151414',
      rotation: [0, 0, 1.5708],
    },
  ],
  hooks: [
    {
      tag: 'horn-sounds',
      at: [0, 1, 2],
    },
    {
      tag: 'handprint-on-glass',
      at: [0.95, 1.4, 0],
    },
  ],
});
