import PoiType from '../../types/poi';

/** A log shelter on an old hiking trail, with a register nobody signs any more. */
export default PoiType.define({
  id: 'poi.trail-shelter',
  name: 'Collapsed Trail Shelter',
  zones: ['zone.campground-edge', 'zone.whispering-pines'],
  weight: 2,
  radius: 7,
  minSpacing: 170,
  setting: 'DRY',
  parts: {
    group: 'trail-shelter',
    slots: [
      {
        slot: 'SHELTER',
        count: [1, 1],
      },
      {
        slot: 'BELONGINGS',
        count: [1, 2],
      },
      {
        slot: 'OCCUPANT',
        count: [0, 1],
      },
      {
        slot: 'LORE',
        count: [1, 1],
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
