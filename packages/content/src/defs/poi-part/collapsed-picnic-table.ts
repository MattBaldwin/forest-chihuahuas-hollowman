import PoiPartType from '../../types/poi-part';

/** Two picnic tables, one tipped and splintered. */
export default PoiPartType.define({
  id: 'poi-part.collapsed-picnic-table',
  name: 'Collapsed Picnic Tables',
  groups: ['rotted-picnic-site'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 1.0,
    height: 0.8,
  },
  placeholder: [
    {
      shape: 'BOX',
      size: [2.0, 0.08, 0.8],
      at: [0, 0.4, 0],
      color: '#3b3024',
      rotation: [0.5, 0.3, 0.1],
    },
    {
      shape: 'BOX',
      size: [2.0, 0.08, 0.8],
      at: [1.6, 0.75, 1.2],
      color: '#3b3024',
      rotation: [0, 0.8, 0],
    },
  ],
});
