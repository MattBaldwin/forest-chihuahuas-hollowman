import PoiPartType from '../../types/poi-part';

/** A pack dropped mid-stride, straps still buckled. */
export default PoiPartType.define({
  id: 'poi-part.dropped-pack',
  name: 'Dropped Pack',
  groups: [
    'hollowed-campsite',
    'trail-shelter',
    'abandoned-scout-camp',
    'deer-stand',
    'abandoned-car',
    'rotted-picnic-site',
  ],
  slot: 'LOOT',
  lootRolls: [1, 2],
  distance: [0.7, 1.0],
  placeholder: [
    {
      shape: 'BOX',
      size: [0.45, 0.6, 0.3],
      at: [0, 0.3, 0],
      color: '#3f4a3a',
      rotation: [0.3, 0, 0.2],
    },
  ],
});
