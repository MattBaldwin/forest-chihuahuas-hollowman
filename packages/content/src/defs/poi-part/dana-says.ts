import PoiPartType from '../../types/poi-part';

/** A notebook shared by two people; the second handwriting stops halfway down a page. */
export default PoiPartType.define({
  id: 'poi-part.dana-says',
  name: 'Two Handwritings',
  groups: ['hollowed-campsite', 'deer-stand', 'overgrown-grave-plot'],
  slot: 'LORE',
  text: "Dana says the trees moved. I told her it was the fog. I'm writing this down because I don't believe me either.",
  placeholder: [
    { shape: 'STUMP', size: [1.25, 0.57, 1.25], at: [0, 0.165, 0], color: '#4a3b2d' },
    { shape: 'CYLINDER', size: [0.47, 0.012, 0.47], at: [0, 0.452, 0], color: '#8a7355' },
    { shape: 'CYLINDER', size: [0.2, 0.004, 0.2], at: [0.02, 0.459, 0.01], color: '#7a6448' },
    {
      shape: 'BOX',
      size: [0.3, 0.018, 0.23],
      at: [0, 0.47, 0],
      color: '#3f4a4c',
      rotation: [0, 0.2, 0],
      bevel: 0.006,
    },
    {
      shape: 'TARP',
      size: [0.145, 0.02, 0.21],
      at: [-0.072, 0.492, 0.015],
      color: '#b5aa90',
      rotation: [0, 0.2, 0.06],
    },
    {
      shape: 'TARP',
      size: [0.145, 0.02, 0.21],
      at: [0.072, 0.492, -0.015],
      color: '#aea389',
      rotation: [0, 0.2, -0.06],
    },
  ],
});
