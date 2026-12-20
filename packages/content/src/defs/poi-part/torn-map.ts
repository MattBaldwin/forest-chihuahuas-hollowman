import PoiPartType from '../../types/poi-part';

/** A trail map torn in half, one route traced over and over. */
export default PoiPartType.define({
  id: 'poi-part.torn-map',
  name: 'Torn Trail Map',
  groups: ['hollowed-campsite', 'rotted-picnic-site', 'abandoned-scout-camp', 'abandoned-car'],
  slot: 'LORE',
  text: 'Someone has circled the campground in red and written beside it: "the only place it won\'t follow".',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.4, 0.01, 0.3],
      at: [0, 0.01, 0],
      color: '#7a705a',
      rotation: [0, 0.4, 0],
    },
  ],
});
