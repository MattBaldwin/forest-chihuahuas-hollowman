import PoiType from '../../types/poi';

/** A forest chapel burned to its black frame long ago. Nobody remembers who built it. */
export default PoiType.define({
  id: 'poi.burned-church',
  name: 'Burned Church',
  zones: ['zone.bone-orchard', 'zone.hollowheart'],
  weight: 2,
  radius: 14,
  minSpacing: 320,
  setting: 'DRY',
  parts: {
    group: 'burned-church',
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
