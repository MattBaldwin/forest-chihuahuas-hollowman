import PoiPartType from '../../types/poi-part';

/** A child's bear, sat upright, facing the way you came. */
export default PoiPartType.define({
  id: 'poi-part.faded-teddy-bear',
  name: 'Faded Teddy Bear',
  groups: ['hollowed-campsite', 'rotted-picnic-site', 'overgrown-grave-plot', 'bone-cairn'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'SPHERE',
      size: [0.22, 0.26, 0.18],
      at: [0, 0.13, 0],
      color: '#86705a',
    },
    {
      shape: 'SPHERE',
      size: [0.16, 0.16, 0.15],
      at: [0, 0.33, 0],
      color: '#86705a',
    },
  ],
  hooks: [
    {
      tag: 'toy-facing-you',
      at: [0, 0.2, 0],
    },
  ],
});
