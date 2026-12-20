import PoiPartType from '../../types/poi-part';

/** A journal left open on a stump, pages swollen with damp. */
export default PoiPartType.define({
  id: 'poi-part.journal-on-stump',
  name: 'Journal on a Stump',
  groups: ['hollowed-campsite', 'trail-shelter', 'rotted-picnic-site'],
  slot: 'LORE',
  text: 'Day 3. The fire went out while we slept. Something walked around the tent until dawn. It never came in. It just kept walking.',
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.6, 0.45, 0.6],
      at: [0, 0.22, 0],
      color: '#2b2119',
    },
    {
      shape: 'BOX',
      size: [0.2, 0.04, 0.28],
      at: [0, 0.47, 0],
      color: '#6b5a44',
    },
  ],
});
