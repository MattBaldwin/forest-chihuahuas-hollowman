import PoiPartType from '../../types/poi-part';

/** Seven pairs of boots lined up neatly, as for inspection. Nobody came back for them. */
export default PoiPartType.define({
  id: 'poi-part.boots-lined-up',
  name: 'Boots Lined Up',
  groups: ['abandoned-scout-camp', 'wrong-thing'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.2, 0.25, 0.3],
      at: [-0.9, 0.12, 0],
      color: '#1f1c19',
    },
    {
      shape: 'BOX',
      size: [0.2, 0.25, 0.3],
      at: [-0.6, 0.12, 0],
      color: '#1f1c19',
    },
    {
      shape: 'BOX',
      size: [0.2, 0.25, 0.3],
      at: [-0.3, 0.12, 0],
      color: '#1f1c19',
    },
    {
      shape: 'BOX',
      size: [0.2, 0.25, 0.3],
      at: [0.0, 0.12, 0],
      color: '#1f1c19',
    },
    {
      shape: 'BOX',
      size: [0.2, 0.25, 0.3],
      at: [0.3, 0.12, 0],
      color: '#1f1c19',
    },
    {
      shape: 'BOX',
      size: [0.2, 0.25, 0.3],
      at: [0.6, 0.12, 0],
      color: '#1f1c19',
    },
    {
      shape: 'BOX',
      size: [0.2, 0.25, 0.3],
      at: [0.9, 0.12, 0],
      color: '#1f1c19',
    },
  ],
  hooks: [
    {
      tag: 'one-pair-missing',
      at: [0, 0.1, 0],
    },
  ],
});
