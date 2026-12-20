import PoiType from '../../types/poi';

/** A car driven down a fire road that ends nowhere, doors open. */
export default PoiType.define({
  id: 'poi.abandoned-car',
  name: 'Abandoned Car',
  zones: ['zone.campground-edge', 'zone.whispering-pines', 'zone.drowned-hollow'],
  weight: 2,
  radius: 7,
  minSpacing: 170,
  setting: 'DRY',
  parts: {
    group: 'abandoned-car',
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
        slot: 'LORE',
        count: [0, 1],
      },
      {
        slot: 'LOOT',
        count: [1, 1],
      },
    ],
  },
  uniqueVariants: false,
});
