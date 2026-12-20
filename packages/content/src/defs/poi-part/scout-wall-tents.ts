import PoiPartType from '../../types/poi-part';

/** Three wall tents in a row, cots made, nobody home. */
export default PoiPartType.define({
  id: 'poi-part.scout-wall-tents',
  name: 'Scout Wall Tents',
  groups: ['abandoned-scout-camp'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 4.5,
    height: 2,
  },
  placeholder: [
    {
      shape: 'WEDGE',
      size: [2.4, 2.0, 3.0],
      at: [-3.2, 1.0, 0],
      color: '#5d5a4c',
    },
    {
      shape: 'WEDGE',
      size: [2.4, 2.0, 3.0],
      at: [0, 1.0, 0],
      color: '#5d5a4c',
    },
    {
      shape: 'WEDGE',
      size: [2.4, 2.0, 3.0],
      at: [3.2, 1.0, 0],
      color: '#5d5a4c',
    },
  ],
  hooks: [
    {
      tag: 'lantern-in-tent',
      at: [0, 1, 0],
    },
  ],
});
