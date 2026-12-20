import PoiType from '../../types/poi';

/** A hunter's stand overlooking a game trail. Good for seeing far; good for being seen. */
export default PoiType.define({
  id: 'poi.deer-stand',
  name: 'Deer Stand',
  zones: ['zone.campground-edge', 'zone.whispering-pines', 'zone.drowned-hollow'],
  weight: 2,
  radius: 5,
  minSpacing: 150,
  setting: 'DRY',
  parts: {
    group: 'deer-stand',
    slots: [
      {
        slot: 'SHELTER',
        count: [1, 1],
      },
      {
        slot: 'BELONGINGS',
        count: [0, 1],
      },
      {
        slot: 'LORE',
        count: [0, 1],
      },
      {
        slot: 'LOOT',
        count: [1, 1],
      },
      {
        slot: 'SCARE',
        count: [0, 1],
      },
    ],
  },
  uniqueVariants: false,
});
