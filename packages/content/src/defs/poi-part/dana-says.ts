import PoiPartType from '../../types/poi-part';

/** A notebook shared by two people; the second handwriting stops halfway down a page. */
export default PoiPartType.define({
  id: 'poi-part.dana-says',
  name: 'Two Handwritings',
  groups: ['hollowed-campsite', 'deer-stand', 'overgrown-grave-plot'],
  slot: 'LORE',
  text: "Dana says the trees moved. I told her it was the fog. I'm writing this down because I don't believe me either.",
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.6, 0.45, 0.6],
      at: [0, 0.22, 0],
      color: '#2b2119',
    },
    {
      shape: 'BOX',
      size: [0.2, 0.04, 0.28],
      at: [0, 0.47, 0],
      color: '#5c5044',
    },
  ],
});
