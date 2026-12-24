import PoiPartType from '../../types/poi-part';

/** A hammock strung between nothing, swaying with a weight in it. */
export default PoiPartType.define({
  id: 'poi-part.swaying-hammock',
  name: 'Swaying Hammock',
  groups: ['hollowed-campsite', 'abandoned-scout-camp', 'deer-stand'],
  slot: 'SCARE',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.7, 0.25, 2.2],
      at: [0, 1.0, 0],
      color: '#7f5546',
      rotation: [0, 0, 0.1],
    },
  ],
  hooks: [
    {
      tag: 'hammock-swings',
      at: [0, 1, 0],
    },
  ],
});
