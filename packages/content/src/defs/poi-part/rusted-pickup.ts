import PoiPartType from '../../types/poi-part';

/** A pickup with flat tyres and both doors open, dome light long dead. */
export default PoiPartType.define({
  id: 'poi-part.rusted-pickup',
  name: 'Rusted Pickup',
  groups: ['hollowed-campsite', 'abandoned-car'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 2.2,
    height: 2,
  },
  placeholder: [
    {
      shape: 'BOX',
      size: [2.0, 0.9, 4.6],
      at: [0, 0.8, 0],
      color: '#3a2e26',
    },
    {
      shape: 'BOX',
      size: [1.9, 0.8, 1.6],
      at: [0, 1.65, 0.7],
      color: '#3a2e26',
    },
    {
      shape: 'BOX',
      size: [1.7, 0.5, 0.05],
      at: [0, 1.7, 1.51],
      color: '#0e1214',
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 0.28, 0.7],
      at: [-0.95, 0.35, -1.45],
      color: '#151414',
      rotation: [0, 0, 1.5708],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 0.28, 0.7],
      at: [-0.95, 0.35, 1.45],
      color: '#151414',
      rotation: [0, 0, 1.5708],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 0.28, 0.7],
      at: [0.95, 0.35, -1.45],
      color: '#151414',
      rotation: [0, 0, 1.5708],
    },
    {
      shape: 'CYLINDER',
      size: [0.7, 0.28, 0.7],
      at: [0.95, 0.35, 1.45],
      color: '#151414',
      rotation: [0, 0, 1.5708],
    },
  ],
  hooks: [
    {
      tag: 'headlights-flicker',
      at: [0, 1, 2.35],
    },
    {
      tag: 'shape-behind-vehicle',
      at: [0, 0.8, -3],
    },
  ],
});
