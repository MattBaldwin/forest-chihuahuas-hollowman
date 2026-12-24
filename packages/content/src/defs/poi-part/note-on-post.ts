import PoiPartType from '../../types/poi-part';

/** A note nailed to a post, written in capitals, the pen pressed through the paper. */
export default PoiPartType.define({
  id: 'poi-part.note-on-post',
  name: 'Note Nailed to a Post',
  groups: ['hollowed-campsite', 'trail-shelter', 'deer-stand', 'abandoned-car'],
  slot: 'LORE',
  text: 'KEEP THE FIRE LIT. The light holds them back. Do not let it go out. DO NOT LET IT GO OUT.',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.12, 1.4, 0.12],
      at: [0, 0.7, 0],
      color: '#5f4d3b',
    },
    {
      shape: 'BOX',
      size: [0.22, 0.3, 0.01],
      at: [0, 1.15, 0.07],
      color: '#8a826e',
    },
  ],
});
