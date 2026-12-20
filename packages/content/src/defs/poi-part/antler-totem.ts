import PoiPartType from '../../types/poi-part';

/** A post crowned with antlers and wound with hair. */
export default PoiPartType.define({
  id: 'poi-part.antler-totem',
  name: 'Antler Totem',
  groups: ['bone-cairn'],
  slot: 'SHELTER',
  placement: 'CENTRE',
  blocker: {
    radius: 0.3,
    height: 2.8,
  },
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.2, 2.8, 0.2],
      at: [0, 1.4, 0],
      color: '#2b2119',
    },
    {
      shape: 'CYLINDER',
      size: [0.05, 0.8, 0.05],
      at: [-0.25, 2.7, 0],
      color: '#b0a690',
      rotation: [0, 0, -0.6],
    },
    {
      shape: 'CYLINDER',
      size: [0.05, 0.8, 0.05],
      at: [0.25, 2.7, 0],
      color: '#b0a690',
      rotation: [0, 0, 0.6],
    },
  ],
  hooks: [
    {
      tag: 'totem-faces-you',
      at: [0, 2.5, 0],
    },
  ],
});
