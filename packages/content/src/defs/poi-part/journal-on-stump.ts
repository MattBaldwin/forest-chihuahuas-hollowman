import PoiPartType from '../../types/poi-part';

/** A journal left open on a stump, pages swollen with damp. */
export default PoiPartType.define({
  id: 'poi-part.journal-on-stump',
  name: 'Journal on a Stump',
  groups: ['hollowed-campsite', 'trail-shelter', 'rotted-picnic-site'],
  slot: 'LORE',
  text: 'Day 3. The fire went out while we slept. Something walked around the tent until dawn. It never came in. It just kept walking.',
  placeholder: [
    { shape: 'STUMP', size: [1.25, 0.57, 1.25], at: [0, 0.165, 0], color: '#4a3b2d' },
    { shape: 'CYLINDER', size: [0.47, 0.012, 0.47], at: [0, 0.452, 0], color: '#8a7355' },
    { shape: 'CYLINDER', size: [0.2, 0.004, 0.2], at: [0.02, 0.459, 0.01], color: '#7a6448' },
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
