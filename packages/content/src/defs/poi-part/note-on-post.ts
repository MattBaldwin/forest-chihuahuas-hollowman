import PoiPartType from '../../types/poi-part';

/** A note nailed to a post, written in capitals, the pen pressed through the paper. */
export default PoiPartType.define({
  id: 'poi-part.note-on-post',
  name: 'Note Nailed to a Post',
  groups: ['hollowed-campsite', 'trail-shelter', 'deer-stand', 'abandoned-car', 'trail-sign'],
  slot: 'LORE',
  text: 'KEEP THE FIRE LIT. The light holds them back. Do not let it go out. DO NOT LET IT GO OUT.',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.13, 1.52, 0.13],
      at: [0.005, 0.66, 0.0],
      color: '#5b4a39',
      rotation: [0.0, 0, 0.02],
    },
    {
      shape: 'CLOTH',
      size: [0.21, 0.29, 0.03],
      at: [0, 1.12, 0.08],
      color: '#b0a68c',
      rotation: [0, 0, 0.06],
    },
    { shape: 'SPHERE', size: [0.018, 0.018, 0.012], at: [0, 1.25, 0.1], color: '#2a2a26' },
  ],
});
