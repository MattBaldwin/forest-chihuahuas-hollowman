import PoiPartType from '../../types/poi-part';

/** What the forest left: bones, a torn jacket, no sign of a struggle. */
export default PoiPartType.define({
  id: 'poi-part.scattered-remains',
  name: 'Scattered Remains',
  groups: ['hollowed-campsite', 'overgrown-grave-plot', 'bone-cairn', 'collapsed-root-cellar'],
  slot: 'OCCUPANT',
  placeholder: [
    {
      shape: 'SPHERE',
      size: [0.22, 0.2, 0.26],
      at: [0, 0.1, 0],
      color: '#a39a88',
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 0.45, 0.06],
      at: [0.3, 0.04, 0.2],
      color: '#a39a88',
      rotation: [1.5708, 0.4, 0],
    },
    {
      shape: 'CYLINDER',
      size: [0.06, 0.4, 0.06],
      at: [-0.25, 0.04, 0.35],
      color: '#9a917f',
      rotation: [1.5708, -0.7, 0],
    },
    {
      shape: 'BOX',
      size: [0.5, 0.06, 0.7],
      at: [0.1, 0.03, -0.3],
      color: '#3b3328',
    },
  ],
  hooks: [
    {
      tag: 'remains-gone-on-return',
      at: [0, 0.1, 0],
    },
  ],
});
