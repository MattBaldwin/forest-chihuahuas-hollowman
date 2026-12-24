import PoiPartType from '../../types/poi-part';

/** A journal left open on a stump, pages swollen with damp. */
export default PoiPartType.define({
  id: 'poi-part.journal-on-stump',
  name: 'Journal on a Stump',
  groups: ['hollowed-campsite', 'trail-shelter', 'rotted-picnic-site'],
  slot: 'LORE',
  text: 'Day 3. The fire went out while we slept. Something walked around the tent until dawn. It never came in. It just kept walking.',
  placeholder: [
    { shape: 'CYLINDER', size: [0.5, 0.45, 0.5], at: [0, 0.225, 0], color: '#4a3b2d' },
    { shape: 'CYLINDER', size: [0.46, 0.015, 0.46], at: [0, 0.455, 0], color: '#8a7355' },
    {
      shape: 'CYLINDER',
      size: [0.148, 0.386, 0.148],
      at: [0.297, 0.045, -0.002],
      color: '#443629',
      rotation: [3.0, 0, -0.992],
    },
    {
      shape: 'CYLINDER',
      size: [0.116, 0.427, 0.116],
      at: [0.058, 0.055, 0.309],
      color: '#443629',
      rotation: [2.143, 0, -0.081],
    },
    {
      shape: 'CYLINDER',
      size: [0.136, 0.397, 0.136],
      at: [-0.254, 0.067, 0.135],
      color: '#443629',
      rotation: [2.714, 0, 0.795],
    },
    {
      shape: 'CYLINDER',
      size: [0.116, 0.404, 0.116],
      at: [-0.185, 0.049, -0.242],
      color: '#443629',
      rotation: [-2.218, 0, 0.463],
    },
    {
      shape: 'CYLINDER',
      size: [0.13, 0.409, 0.13],
      at: [0.112, 0.049, -0.287],
      color: '#443629',
      rotation: [-2.185, 0, -0.388],
    },
    {
      shape: 'BOX',
      size: [0.3, 0.018, 0.23],
      at: [0, 0.47, 0],
      color: '#5a4332',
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
