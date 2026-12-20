import PoiPartType from '../../types/poi-part';

/** Little toys set out in a line, leading off into the trees. */
export default PoiPartType.define({
  id: 'poi-part.toys-in-a-row',
  name: 'Toys in a Row',
  groups: ['hollowed-campsite', 'rotted-picnic-site', 'overgrown-grave-plot', 'bone-cairn'],
  slot: 'SCARE',
  placeholder: [
    {
      shape: 'SPHERE',
      size: [0.15, 0.15, 0.15],
      at: [0, 0.07, 0.0],
      color: '#5e564c',
    },
    {
      shape: 'SPHERE',
      size: [0.15, 0.15, 0.15],
      at: [0, 0.07, 0.6],
      color: '#5e564c',
    },
    {
      shape: 'SPHERE',
      size: [0.15, 0.15, 0.15],
      at: [0, 0.07, 1.2],
      color: '#5e564c',
    },
    {
      shape: 'SPHERE',
      size: [0.15, 0.15, 0.15],
      at: [0, 0.07, 1.8],
      color: '#5e564c',
    },
    {
      shape: 'SPHERE',
      size: [0.15, 0.15, 0.15],
      at: [0, 0.07, 2.4],
      color: '#5e564c',
    },
  ],
  hooks: [
    {
      tag: 'toys-move-closer',
      at: [0, 0.1, 3],
    },
  ],
});
