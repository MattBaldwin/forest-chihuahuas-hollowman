import PoiPartType from '../../types/poi-part';

/** A jacket and boots laid out flat as if the person inside just ran out of themselves. */
export default PoiPartType.define({
  id: 'poi-part.empty-husk',
  name: 'Empty Clothes',
  groups: ['hollowed-campsite', 'abandoned-scout-camp'],
  slot: 'OCCUPANT',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.6, 0.08, 0.8],
      at: [0, 0.04, 0],
      color: '#5b3b2a',
    },
    {
      shape: 'BOX',
      size: [0.2, 0.25, 0.3],
      at: [-0.15, 0.12, -0.7],
      color: '#1f1c19',
    },
    {
      shape: 'BOX',
      size: [0.2, 0.25, 0.3],
      at: [0.15, 0.12, -0.75],
      color: '#1f1c19',
    },
  ],
  hooks: [
    {
      tag: 'footprints-lead-away',
      at: [0, 0, -1.5],
    },
  ],
});
