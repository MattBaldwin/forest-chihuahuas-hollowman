import PoiPartType from '../../types/poi-part';

/** A three-sided log shelter on the trail, its roof caved on one side. */
export default PoiPartType.define({
  id: 'poi-part.collapsed-trail-shelter',
  name: 'Collapsed Trail Shelter',
  groups: ['trail-shelter'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 1.8,
    height: 2,
  },
  placeholder: [
    {
      shape: 'BOX',
      size: [4, 1.4, 0.25],
      at: [0, 0.7, -1.5],
      color: '#2f261d',
    },
    {
      shape: 'BOX',
      size: [0.25, 1.4, 3],
      at: [-2, 0.7, 0],
      color: '#2f261d',
    },
    {
      shape: 'BOX',
      size: [0.25, 0.9, 3],
      at: [2, 0.45, 0],
      color: '#2f261d',
      rotation: [0, 0, 0.3],
    },
    {
      shape: 'WEDGE',
      size: [4.4, 1.0, 3.4],
      at: [0, 1.7, 0],
      color: '#24201b',
      rotation: [0.2, 0, 0.15],
    },
  ],
  hooks: [
    {
      tag: 'scratching-on-logs',
      at: [0, 0.8, -1.4],
    },
  ],
});
