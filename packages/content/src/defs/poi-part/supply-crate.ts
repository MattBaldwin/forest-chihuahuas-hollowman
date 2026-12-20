import PoiPartType from '../../types/poi-part';

/** A wooden crate with its lid prised half off. */
export default PoiPartType.define({
  id: 'poi-part.supply-crate',
  name: 'Supply Crate',
  groups: [
    'hollowed-campsite',
    'rotted-picnic-site',
    'trail-shelter',
    'deer-stand',
    'abandoned-car',
    'abandoned-scout-camp',
    'sunken-cabin',
    'burned-church',
    'overgrown-grave-plot',
    'bone-cairn',
    'collapsed-root-cellar',
  ],
  slot: 'LOOT',
  lootRolls: [1, 2],
  placeholder: [
    {
      shape: 'BOX',
      size: [0.7, 0.5, 0.5],
      at: [0, 0.25, 0],
      color: '#3b3226',
    },
  ],
});
