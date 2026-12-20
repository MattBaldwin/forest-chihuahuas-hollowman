import PoiPartType from '../../types/poi-part';

/** A trapper's cabin sunk to its windowsills in the soft ground. */
export default PoiPartType.define({
  id: 'poi-part.sunken-cabin-shell',
  name: 'Sunken Cabin',
  groups: ['sunken-cabin'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 2.6,
    height: 3,
  },
  placeholder: [
    {
      shape: 'BOX',
      size: [5, 2.4, 4],
      at: [0, 0.6, 0],
      color: '#2a241e',
      rotation: [0.08, 0, 0.12],
    },
    {
      shape: 'WEDGE',
      size: [5.4, 1.6, 4.4],
      at: [0.2, 2.4, 0],
      color: '#1f1b17',
      rotation: [0.08, 0, 0.12],
    },
    {
      shape: 'BOX',
      size: [0.8, 0.8, 0.05],
      at: [1.2, 1.2, 2.02],
      color: '#050505',
    },
  ],
  hooks: [
    {
      tag: 'face-at-cabin-window',
      at: [1.2, 1.2, 2.05],
    },
    {
      tag: 'door-bangs',
      at: [-1.2, 0.8, 2.05],
    },
  ],
});
