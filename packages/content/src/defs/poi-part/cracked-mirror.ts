import PoiPartType from '../../types/poi-part';

/** A hand mirror propped against a rock, facing the treeline. */
export default PoiPartType.define({
  id: 'poi-part.cracked-mirror',
  name: 'Cracked Mirror',
  groups: ['hollowed-campsite', 'sunken-cabin', 'burned-church', 'collapsed-root-cellar'],
  slot: 'SCARE',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.4, 0.6, 0.03],
      at: [0, 0.5, 0],
      color: '#6d7478',
      rotation: [-0.3, 0, 0],
    },
  ],
  hooks: [
    {
      tag: 'face-in-mirror',
      at: [0, 0.5, 0],
    },
  ],
});
