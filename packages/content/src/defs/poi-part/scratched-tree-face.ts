import PoiPartType from '../../types/poi-part';

/** A face cut into a stump at head height for a child. */
export default PoiPartType.define({
  id: 'poi-part.scratched-tree-face',
  name: 'Face Cut into Bark',
  groups: [
    'hollowed-campsite',
    'trail-shelter',
    'deer-stand',
    'bone-cairn',
    'overgrown-grave-plot',
  ],
  slot: 'SCARE',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.5, 1.2, 0.5],
      at: [0, 0.6, 0],
      color: '#2b2119',
    },
    {
      shape: 'SPHERE',
      size: [0.06, 0.06, 0.02],
      at: [-0.08, 0.95, 0.25],
      color: '#050505',
    },
    {
      shape: 'SPHERE',
      size: [0.06, 0.06, 0.02],
      at: [0.08, 0.95, 0.25],
      color: '#050505',
    },
    {
      shape: 'BOX',
      size: [0.18, 0.05, 0.02],
      at: [0, 0.78, 0.25],
      color: '#050505',
    },
  ],
  hooks: [
    {
      tag: 'stump-face-moves',
      at: [0, 0.9, 0.3],
    },
  ],
});
