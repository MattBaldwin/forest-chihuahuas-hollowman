import PoiPartType from '../../types/poi-part';

/** A picnic table furred with moss, one bench collapsed. */
export default PoiPartType.define({
  id: 'poi-part.rotted-picnic-table',
  name: 'Rotted Picnic Table',
  groups: ['rotted-picnic-site'],
  slot: 'BELONGINGS',
  blocker: {
    radius: 1,
    height: 0.8,
  },
  placeholder: [
    {
      shape: 'BOX',
      size: [2.0, 0.08, 0.8],
      at: [0, 0.75, 0],
      color: '#3b3024',
      rotation: [0, 0, 0.06],
    },
    {
      shape: 'BOX',
      size: [2.0, 0.06, 0.3],
      at: [0, 0.45, 0.6],
      color: '#3b3024',
    },
    {
      shape: 'BOX',
      size: [2.0, 0.06, 0.3],
      at: [0, 0.42, -0.6],
      color: '#33291f',
      rotation: [0, 0, 0.12],
    },
    {
      shape: 'BOX',
      size: [0.08, 0.75, 1.4],
      at: [0.8, 0.37, 0],
      color: '#33291f',
    },
    {
      shape: 'BOX',
      size: [0.08, 0.75, 1.4],
      at: [-0.8, 0.37, 0],
      color: '#33291f',
    },
  ],
});
