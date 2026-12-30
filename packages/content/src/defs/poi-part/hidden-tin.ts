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
    'dropped-camp',
  ],
  slot: 'LOOT',
  lootRolls: [1, 1],
  distance: [0.6, 1.0],
  placeholder: [
    {
      shape: 'BOX',
      size: [0.14, 0.045, 0.1],
      at: [0, 0.035, 0],
      color: '#7d6a45',
      rotation: [0.1, 0.4, 0],
      bevel: 0.012,
    },
    {
      shape: 'BOX',
      size: [0.145, 0.014, 0.104],
      at: [-0.03, 0.075, -0.05],
      color: '#8d7a52',
      rotation: [-0.7, 0.4, 0],
      bevel: 0.006,
    },
    { shape: 'MOUND', size: [0.5, 0.05, 0.45], at: [0, 0.01, 0], color: '#5b4a30' },
  ],
});
