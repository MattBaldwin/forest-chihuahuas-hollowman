import PoiPartType from '../../types/poi-part';

/** Pews burned to their frames, still in their rows. */
export default PoiPartType.define({
  id: 'poi-part.charred-pews',
  name: 'Charred Pews',
  groups: ['burned-church'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'BOX',
      size: [2.4, 0.5, 0.4],
      at: [0, 0.25, -1.2],
      color: '#1a1715',
      rotation: [0, -0.12, 0],
    },
    {
      shape: 'BOX',
      size: [2.4, 0.5, 0.4],
      at: [0, 0.25, 0],
      color: '#1a1715',
      rotation: [0, 0.0, 0],
    },
    {
      shape: 'BOX',
      size: [2.4, 0.5, 0.4],
      at: [0, 0.25, 1.2],
      color: '#1a1715',
      rotation: [0, 0.12, 0],
    },
  ],
});
