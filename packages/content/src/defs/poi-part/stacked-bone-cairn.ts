import PoiPartType from '../../types/poi-part';

/** Stones and bones stacked into a cairn as tall as a person. A boundary marker, or a warning. */
export default PoiPartType.define({
  id: 'poi-part.stacked-bone-cairn',
  name: 'Bone Cairn',
  groups: ['bone-cairn'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 0.9,
    height: 1.8,
  },
  placeholder: [
    {
      shape: 'SPHERE',
      size: [1.6, 0.8, 1.6],
      at: [0, 0.4, 0],
      color: '#3a3a37',
    },
    {
      shape: 'SPHERE',
      size: [1.1, 0.7, 1.1],
      at: [0, 1.0, 0],
      color: '#3a3a37',
    },
    {
      shape: 'SPHERE',
      size: [0.7, 0.6, 0.7],
      at: [0, 1.5, 0],
      color: '#a39a88',
    },
  ],
  hooks: [
    {
      tag: 'cairn-restacked',
      at: [0, 1.8, 0],
    },
  ],
});
