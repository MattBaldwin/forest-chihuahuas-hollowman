import PoiPartType from '../../types/poi-part';

/** A notebook shared by two people; the second handwriting stops halfway down a page. */
export default PoiPartType.define({
  id: 'poi-part.dana-says',
  name: 'Two Handwritings',
  groups: ['hollowed-campsite', 'deer-stand', 'overgrown-grave-plot'],
  slot: 'LORE',
  text: "Dana says the trees moved. I told her it was the fog. I'm writing this down because I don't believe me either.",
  placeholder: [
    { shape: 'CYLINDER', size: [0.5, 0.45, 0.5], at: [0, 0.225, 0], color: '#4a3b2d' },
    { shape: 'CYLINDER', size: [0.46, 0.015, 0.46], at: [0, 0.455, 0], color: '#8a7355' },
    {
      shape: 'CYLINDER',
      size: [0.129, 0.456, 0.129],
      at: [0.309, 0.073, 0.081],
      color: '#443629',
      rotation: [2.703, 0, -0.871],
    },
    {
      shape: 'CYLINDER',
      size: [0.146, 0.394, 0.146],
      at: [0.11, 0.055, 0.273],
      color: '#443629',
      rotation: [2.213, 0, -0.23],
    },
    {
      shape: 'CYLINDER',
      size: [0.108, 0.401, 0.108],
      at: [-0.258, 0.08, 0.103],
      color: '#443629',
      rotation: [2.873, 0, 0.758],
    },
    {
      shape: 'CYLINDER',
      size: [0.129, 0.379, 0.129],
      at: [-0.25, 0.055, -0.138],
      color: '#443629',
      rotation: [-2.497, 0, 0.713],
    },
    {
      shape: 'CYLINDER',
      size: [0.151, 0.379, 0.151],
      at: [0.195, 0.041, -0.222],
      color: '#443629',
      rotation: [-2.316, 0, -0.666],
    },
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
