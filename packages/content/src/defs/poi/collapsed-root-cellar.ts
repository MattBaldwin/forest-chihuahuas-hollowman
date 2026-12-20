import PoiType from '../../types/poi';

/** A homesteader's root cellar, the house above it long gone. */
export default PoiType.define({
  id: 'poi.collapsed-root-cellar',
  name: 'Collapsed Root Cellar',
  zones: ['zone.drowned-hollow', 'zone.bone-orchard', 'zone.hollowheart'],
  weight: 2,
  radius: 7,
  minSpacing: 200,
  setting: 'DRY',
  parts: {
    group: 'collapsed-root-cellar',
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
        slot: 'OCCUPANT',
        count: [0, 1],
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
