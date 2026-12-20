import PoiPartType from '../../types/poi-part';

/** A single page, folded small, as if it was meant to be hidden. */
export default PoiPartType.define({
  id: 'poi-part.voice-in-the-trees',
  name: 'Last Page',
  groups: ['hollowed-campsite', 'sunken-cabin', 'collapsed-root-cellar', 'burned-church'],
  slot: 'LORE',
  text: "It said my name from the trees. In my mother's voice. I almost went.",
  placeholder: [
    {
      shape: 'BOX',
      size: [0.18, 0.01, 0.24],
      at: [0, 0.01, 0],
      color: '#8a826e',
      rotation: [0, 1.1, 0],
    },
  ],
});
