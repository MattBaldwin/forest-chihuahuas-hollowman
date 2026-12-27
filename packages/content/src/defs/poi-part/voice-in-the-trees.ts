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
      shape: 'TARP',
      size: [0.17, 0.03, 0.23],
      at: [0, 0.025, 0],
      color: '#b0a68c',
      rotation: [0.05, 1.1, 0.05],
    },
  ],
});
