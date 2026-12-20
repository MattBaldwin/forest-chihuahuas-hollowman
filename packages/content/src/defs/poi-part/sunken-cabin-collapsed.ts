import PoiPartType from '../../types/poi-part';

/** A cabin folded in on itself; only the stone chimney stands. */
export default PoiPartType.define({
  id: 'poi-part.sunken-cabin-collapsed',
  name: 'Collapsed Cabin',
  groups: ['sunken-cabin'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 2.6,
    height: 2,
  },
  placeholder: [
    {
      shape: 'BOX',
      size: [5, 1.2, 4],
      at: [0, 0.2, 0],
      color: '#2a241e',
      rotation: [0, 0, 0.2],
    },
    {
      shape: 'WEDGE',
      size: [5.4, 1.6, 4.4],
      at: [0.4, 1.0, 0.2],
      color: '#1f1b17',
      rotation: [0.3, 0.2, 0.4],
    },
    {
      shape: 'CYLINDER',
      size: [0.6, 1.8, 0.6],
      at: [-2, 0.9, -1.5],
      color: '#3a3633',
    },
  ],
  hooks: [
    {
      tag: 'voice-under-boards',
      at: [0, 0.3, 0],
    },
  ],
});
