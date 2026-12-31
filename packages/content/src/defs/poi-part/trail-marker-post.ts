import PoiPartType from '../../types/poi-part';

/** A trail marker leaning out of the leaves, its painted blaze nearly gone. */
export default PoiPartType.define({
  id: 'poi-part.trail-marker-post',
  name: 'Trail Marker Post',
  groups: ['rotted-picnic-site', 'trail-shelter', 'trail-sign'],
  slot: 'BELONGINGS',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.12, 1.3, 0.12],
      at: [0, 0.65, 0],
      color: '#3a3026',
      rotation: [0, 0, 0.12],
    },
    {
      shape: 'BOX',
      size: [0.16, 0.16, 0.02],
      at: [0.05, 1.15, 0.07],
      color: '#5a4a2a',
    },
  ],
});
