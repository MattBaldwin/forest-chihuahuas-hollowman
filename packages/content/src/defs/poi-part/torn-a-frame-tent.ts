import PoiPartType from '../../types/poi-part';

/** A canvas A-frame slashed open down one side. */
export default PoiPartType.define({
  id: 'poi-part.torn-a-frame-tent',
  name: 'Torn A-Frame Tent',
  groups: ['hollowed-campsite', 'abandoned-scout-camp'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 1.1,
    height: 1.2,
  },
  placeholder: [
    {
      shape: 'WEDGE',
      size: [1.8, 1.2, 2.4],
      at: [0, 0.6, 0],
      color: '#a3713c',
    },
    {
      shape: 'WEDGE',
      size: [0.9, 0.6, 0.8],
      at: [0.5, 0.3, 1.4],
      color: '#a3713c',
      rotation: [0.4, 0.5, 0.6],
    },
  ],
  hooks: [
    {
      tag: 'shape-inside-tent',
      at: [0, 0.6, 0],
    },
  ],
});
