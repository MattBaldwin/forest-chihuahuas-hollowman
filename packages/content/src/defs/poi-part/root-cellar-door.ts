import PoiPartType from '../../types/poi-part';

/** A turf-roofed root cellar, the door ajar onto black. */
export default PoiPartType.define({
  id: 'poi-part.root-cellar-door',
  name: 'Root Cellar',
  groups: ['collapsed-root-cellar'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 1.6,
    height: 1.4,
  },
  placeholder: [
    {
      shape: 'SPHERE',
      size: [3.6, 1.4, 3.6],
      at: [0, 0.2, 0],
      color: '#2a2620',
    },
    {
      shape: 'BOX',
      size: [1.0, 1.2, 0.1],
      at: [0, 0.6, 1.55],
      color: '#1b1612',
      rotation: [-0.5, 0, 0],
    },
    {
      shape: 'BOX',
      size: [0.9, 1.0, 0.05],
      at: [0, 0.55, 1.6],
      color: '#020202',
      rotation: [-0.5, 0, 0],
    },
  ],
  hooks: [
    {
      tag: 'door-closes',
      at: [0, 0.6, 1.6],
    },
    {
      tag: 'voice-from-cellar',
      at: [0, -0.5, 0],
    },
  ],
});
