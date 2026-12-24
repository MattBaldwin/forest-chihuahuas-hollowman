import PoiPartType from '../../types/poi-part';

/** A camp chair facing the trees, as if someone sat watching them. */
export default PoiPartType.define({
  id: 'poi-part.folded-camp-chair',
  name: 'Camp Chair',
  groups: ['hollowed-campsite', 'rotted-picnic-site', 'abandoned-scout-camp'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.5, 0.04, 0.5],
      at: [0, 0.45, 0],
      color: '#49664f',
    },
    {
      shape: 'BOX',
      size: [0.5, 0.5, 0.04],
      at: [0, 0.7, -0.25],
      color: '#49664f',
      rotation: [-0.2, 0, 0],
    },
    {
      shape: 'CYLINDER',
      size: [0.03, 0.45, 0.03],
      at: [0.22, 0.22, 0.22],
      color: '#555555',
    },
    {
      shape: 'CYLINDER',
      size: [0.03, 0.45, 0.03],
      at: [-0.22, 0.22, 0.22],
      color: '#555555',
    },
  ],
  hooks: [
    {
      tag: 'chair-turned-around',
      at: [0, 0.5, 0],
    },
  ],
});
