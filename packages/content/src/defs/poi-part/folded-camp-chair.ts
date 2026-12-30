import PoiPartType from '../../types/poi-part';

/** A camp chair facing the trees, as if someone sat watching them. */
export default PoiPartType.define({
  id: 'poi-part.folded-camp-chair',
  name: 'Camp Chair',
  groups: ['hollowed-campsite', 'rotted-picnic-site', 'abandoned-scout-camp', 'dropped-camp'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.028, 0.877, 0.028],
      at: [-0.26, 0.27, -0.06],
      color: '#7a7a76',
      rotation: [0.964, 0, -0.023],
    },
    {
      shape: 'CYLINDER',
      size: [0.028, 0.877, 0.028],
      at: [0.26, 0.27, -0.06],
      color: '#7a7a76',
      rotation: [0.964, 0, 0.023],
    },
    {
      shape: 'CYLINDER',
      size: [0.028, 0.701, 0.028],
      at: [-0.26, 0.265, 0.06],
      color: '#7a7a76',
      rotation: [-0.836, 0, -0.029],
    },
    {
      shape: 'CYLINDER',
      size: [0.028, 0.701, 0.028],
      at: [0.26, 0.265, 0.06],
      color: '#7a7a76',
      rotation: [-0.836, 0, 0.029],
    },
    {
      shape: 'CYLINDER',
      size: [0.026, 0.54, 0.026],
      at: [0.0, 0.5, 0.3],
      color: '#7a7a76',
      rotation: [0.0, 0, -1.571],
    },
    {
      shape: 'CYLINDER',
      size: [0.026, 0.54, 0.026],
      at: [0.0, 0.03, -0.42],
      color: '#7a7a76',
      rotation: [0.0, 0, -1.571],
    },
    {
      shape: 'CYLINDER',
      size: [0.026, 0.54, 0.026],
      at: [0.0, 0.04, 0.32],
      color: '#7a7a76',
      rotation: [0.0, 0, -1.571],
    },
    {
      shape: 'TARP',
      size: [0.52, 0.16, 0.5],
      at: [0, 0.4, 0.06],
      color: '#5a6250',
      rotation: [-0.28, 0, 0],
    },
    {
      shape: 'TARP',
      size: [0.52, 0.14, 0.56],
      at: [0, 0.12, -0.42],
      color: '#5a6250',
      rotation: [0.2, 0, 0],
    },
  ],
  hooks: [
    {
      tag: 'chair-turned-around',
      at: [0, 0.5, 0],
    },
  ],
});
