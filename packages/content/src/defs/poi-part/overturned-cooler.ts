import PoiPartType from '../../types/poi-part';

/** A cooler on its side, lid gone, something dragged out of it. */
export default PoiPartType.define({
  id: 'poi-part.overturned-cooler',
  name: 'Overturned Cooler',
  groups: ['hollowed-campsite', 'rotted-picnic-site', 'abandoned-scout-camp', 'abandoned-car'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.6, 0.4, 0.4],
      at: [0, 0.3, 0],
      color: '#8f4238',
      rotation: [0, 0, 1.5708],
    },
  ],
});
