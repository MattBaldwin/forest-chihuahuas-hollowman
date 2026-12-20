import PoiPartType from '../../types/poi-part';

/** A tobacco tin pushed into the leaves, something rattling inside. */
export default PoiPartType.define({
  id: 'poi-part.hidden-tin',
  name: 'Hidden Tin',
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
  lootRolls: [1, 1],
  distance: [0.6, 1.0],
  placeholder: [
    {
      shape: 'CYLINDER',
      size: [0.25, 0.18, 0.25],
      at: [0, 0.09, 0],
      color: '#55504a',
    },
  ],
});
