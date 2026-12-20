import PoiType from '../../types/poi';

/** A cabin sinking into the black water of the hollow. */
export default PoiType.define({
  id: 'poi.sunken-cabin',
  name: 'Sunken Cabin',
  zones: ['zone.drowned-hollow', 'zone.bone-orchard'],
  weight: 3,
  radius: 9,
  minSpacing: 200,
  setting: 'WATERSIDE',
  parts: {
    group: 'sunken-cabin',
    slots: [
      {
        slot: 'SHELTER',
        count: [1, 1],
      },
      {
        slot: 'BELONGINGS',
        count: [0, 2],
      },
      {
        slot: 'LORE',
        count: [0, 1],
      },
      {
        slot: 'LOOT',
        count: [1, 2],
      },
      {
        slot: 'SCARE',
        count: [0, 1],
      },
    ],
  },
  uniqueVariants: false,
});
