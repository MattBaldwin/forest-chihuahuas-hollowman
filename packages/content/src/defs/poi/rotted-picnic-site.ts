import PoiType from '../../types/poi';

/** A picnic site gone to rot: tables furred with moss, a shelter half fallen. */
export default PoiType.define({
  id: 'poi.rotted-picnic-site',
  name: 'Rotted Picnic Site',
  zones: ['zone.campground-edge', 'zone.whispering-pines'],
  weight: 3,
  radius: 8,
  minSpacing: 160,
  setting: 'DRY',
  parts: {
    group: 'rotted-picnic-site',
    slots: [
      {
        slot: 'SHELTER',
        count: [1, 1],
      },
      {
        slot: 'BELONGINGS',
        count: [1, 3],
      },
      {
        slot: 'OCCUPANT',
        count: [0, 1],
      },
      {
        slot: 'LORE',
        count: [0, 1],
      },
      {
        slot: 'LOOT',
        count: [0, 1],
      },
      {
        slot: 'SCARE',
        count: [0, 1],
      },
    ],
  },
  uniqueVariants: false,
});
