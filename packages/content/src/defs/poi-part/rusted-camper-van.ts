import PoiPartType from '../../types/poi-part';

/** A camper van sunk to its axles, curtains drawn on the inside. */
export default PoiPartType.define({
  id: 'poi-part.rusted-camper-van',
  name: 'Rusted Camper Van',
  groups: ['hollowed-campsite', 'abandoned-car'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 2.3,
    height: 2.3,
  },
  placeholder: [
    {
      shape: 'BOX',
      size: [2.0, 2.0, 4.8],
      at: [0, 1.25, 0],
      color: '#4b4a42',
    },
    {
      shape: 'BOX',
      size: [1.9, 0.6, 0.05],
      at: [0, 1.75, 2.41],
      color: '#0e1214',
    },
    {
      shape: 'BOX',
      size: [0.05, 0.6, 1.4],
      at: [1.01, 1.6, -0.6],
      color: '#0e1214',
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 0.28, 0.7],
      at: [-0.95, 0.35, -1.55],
      color: '#151414',
      rotation: [0, 0, 1.5708],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 0.28, 0.7],
      at: [-0.95, 0.35, 1.55],
      color: '#151414',
      rotation: [0, 0, 1.5708],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 0.28, 0.7],
      at: [0.95, 0.35, -1.55],
      color: '#151414',
      rotation: [0, 0, 1.5708],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 0.28, 0.7],
      at: [0.95, 0.35, 1.55],
      color: '#151414',
      rotation: [0, 0, 1.5708],
    },
  ],
  hooks: [
    {
      tag: 'knocking-inside-van',
      at: [0, 1.2, 0],
    },
    {
      tag: 'face-at-van-window',
      at: [1.05, 1.6, -0.6],
    },
  ],
});
