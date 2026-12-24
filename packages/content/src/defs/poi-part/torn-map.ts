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
      shape: 'TARP',
      size: [0.42, 0.035, 0.3],
      at: [0, 0.03, 0],
      color: '#a89b7c',
      rotation: [0, 0.4, 0.03],
    },
    {
      shape: 'CYLINDER',
      size: [0.005, 0.163, 0.005],
      at: [-0.04, 0.048, 0.005],
      color: '#7a2a20',
      rotation: [1.616, 0, -0.828],
    },
    {
      shape: 'CYLINDER',
      size: [0.005, 0.128, 0.005],
      at: [0.07, 0.048, 0.02],
      color: '#7a2a20',
      rotation: [-1.508, 0, -0.895],
    },
  ],
});
