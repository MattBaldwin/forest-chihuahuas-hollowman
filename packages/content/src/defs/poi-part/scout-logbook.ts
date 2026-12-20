import PoiPartType from '../../types/poi-part';

/** A troop logbook, the last pages in a shaking hand. */
export default PoiPartType.define({
  id: 'poi-part.scout-logbook',
  name: 'Scout Logbook',
  groups: ['abandoned-scout-camp', 'trail-shelter'],
  slot: 'LORE',
  text: 'Roll call. Every name ticked. Then the same names again, the next morning, crossed out one by one.',
  placeholder: [
    {
      shape: 'BOX',
      size: [0.25, 0.06, 0.32],
      at: [0, 0.03, 0],
      color: '#4a3a2a',
    },
  ],
});
