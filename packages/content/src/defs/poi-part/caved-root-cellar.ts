import PoiPartType from '../../types/poi-part';

/** A root cellar whose roof has fallen in; a black hole in the hillside. */
export default PoiPartType.define({
  id: 'poi-part.caved-root-cellar',
  name: 'Caved-In Root Cellar',
  groups: ['collapsed-root-cellar'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  placeholder: [
    {
      shape: 'SPHERE',
      size: [3.6, 0.8, 3.6],
      at: [0, 0.1, 0],
      color: '#2a2620',
    },
    {
      shape: 'CYLINDER',
      size: [1.4, 0.2, 1.4],
      at: [0, 0.42, 0],
      color: '#050505',
    },
    {
      shape: 'BOX',
      size: [1.0, 0.1, 1.2],
      at: [1.0, 0.45, 0.6],
      color: '#1b1612',
      rotation: [0.2, 0.5, 0.4],
    },
  ],
  hooks: [
    {
      tag: 'hand-from-hole',
      at: [0, 0.4, 0],
    },
  ],
});
