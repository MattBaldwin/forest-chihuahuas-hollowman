import PoiPartType from '../../types/poi-part';

/** Small bones strung on twine from a stick. It chimes when there is no wind. */
export default PoiPartType.define({
  id: 'poi-part.bone-wind-chime',
  name: 'Bone Wind Chime',
  groups: ['bone-cairn', 'overgrown-grave-plot', 'hollowed-campsite'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.05, 2.2, 0.05],
      at: [0, 1.1, 0],
      color: '#2b2119',
    },
    {
      shape: 'CYLINDER',
      size: [0.03, 0.25, 0.03],
      at: [0.1, 1.85, 0.0],
      color: '#a39a88',
    },
    {
      shape: 'CYLINDER',
      size: [0.03, 0.25, 0.03],
      at: [0.054, 1.85, 0.084],
      color: '#a39a88',
    },
    {
      shape: 'CYLINDER',
      size: [0.03, 0.25, 0.03],
      at: [-0.042, 1.85, 0.091],
      color: '#a39a88',
    },
    {
      shape: 'CYLINDER',
      size: [0.03, 0.25, 0.03],
      at: [-0.099, 1.85, 0.014],
      color: '#a39a88',
    },
    {
      shape: 'CYLINDER',
      size: [0.03, 0.25, 0.03],
      at: [-0.065, 1.85, -0.076],
      color: '#a39a88',
    },
  ],
  hooks: [
    {
      tag: 'chime-without-wind',
      at: [0, 1.9, 0],
    },
  ],
});
