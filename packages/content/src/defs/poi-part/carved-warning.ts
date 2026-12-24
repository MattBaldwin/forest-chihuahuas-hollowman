import PoiPartType from '../../types/poi-part';

/** Words gouged into a fallen log with a knife. */
export default PoiPartType.define({
  id: 'poi-part.carved-warning',
  name: 'Carved Warning',
  groups: [
    'hollowed-campsite',
    'overgrown-grave-plot',
    'bone-cairn',
    'burned-church',
    'collapsed-root-cellar',
  ],
  slot: 'LORE',
  text: 'Carved deep into the log: IT CANNOT CROSS THE FIRE.',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.42, 2.8, 0.42],
      at: [0, 0.17, 0],
      color: '#4a3b2d',
      rotation: [1.571, 0, 0.3],
    },
    {
      shape: 'CYLINDER',
      size: [0.37, 0.02, 0.37],
      at: [-0.413, 0.17, -1.345],
      color: '#8a7355',
      rotation: [1.571, 0, 0.3],
    },
    {
      shape: 'CYLINDER',
      size: [0.37, 0.02, 0.37],
      at: [0.413, 0.17, 1.345],
      color: '#8a7355',
      rotation: [1.571, 0, 0.3],
    },
    {
      shape: 'CYLINDER',
      size: [0.07, 0.572, 0.07],
      at: [0.26, 0.525, 0.425],
      color: '#4a3b2d',
      rotation: [0.322, 0, -0.593],
    },
    { shape: 'MOUND', size: [1.1, 0.12, 2.6], at: [0, 0.02, 0], color: '#5b4a30' },
  ],
});
