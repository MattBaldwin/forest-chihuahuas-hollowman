import PoiPartType from '../../types/poi-part';

/** A picnic shelter whose roof has slid half off. */
export default PoiPartType.define({
  id: 'poi-part.picnic-shelter-roof',
  name: 'Picnic Shelter',
  groups: ['rotted-picnic-site'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 1.0,
    height: 0.8,
  },
  placeholder: [
    {
      shape: 'WEDGE',
      size: [4.4, 1.2, 3.6],
      at: [0, 3.0, 0],
      color: '#2e2a25',
      rotation: [0, 0, 0.08],
    },
    {
      shape: 'CYLINDER',
      size: [0.15, 2.6, 0.15],
      at: [-1.8, 1.3, -1.4],
      color: '#3a3026',
    },
    {
      shape: 'CYLINDER',
      size: [0.15, 2.6, 0.15],
      at: [-1.8, 1.3, 1.4],
      color: '#3a3026',
    },
    {
      shape: 'CYLINDER',
      size: [0.15, 2.6, 0.15],
      at: [1.8, 1.3, -1.4],
      color: '#3a3026',
    },
    {
      shape: 'CYLINDER',
      size: [0.15, 2.6, 0.15],
      at: [1.8, 1.3, 1.4],
      color: '#3a3026',
    },
    {
      shape: 'BOX',
      size: [2.0, 0.08, 0.8],
      at: [0, 0.75, 0],
      color: '#3b3024',
    },
  ],
  hooks: [
    {
      tag: 'figure-on-roof',
      at: [0, 3.5, 0],
    },
  ],
});
