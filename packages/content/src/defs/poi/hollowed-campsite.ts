import PoiType from '../../types/poi';

/** Another abandoned campsite, its occupants completely hollowed. Built from modular parts, so no two are alike, and never repeated in a session. */
export default PoiType.define({
  id: 'poi.hollowed-campsite',
  name: 'Hollowed Campsite',
  zones: [
    'zone.campground-edge',
    'zone.whispering-pines',
    'zone.drowned-hollow',
    'zone.bone-orchard',
    'zone.hollowheart',
  ],
  // Hostile ground: entering it marks you (#51).
  mark: 2,
  weight: 4,
  radius: 9,
  minPerRing: 1,
  minSpacing: 110,
  setting: 'DRY',
  parts: {
    group: 'hollowed-campsite',
    slots: [
      {
        slot: 'SHELTER',
        count: [1, 1],
      },
      {
        slot: 'BELONGINGS',
        count: [2, 4],
      },
      {
        slot: 'OCCUPANT',
        count: [1, 1],
      },
      {
        slot: 'LORE',
        count: [1, 1],
      },
      {
        slot: 'LOOT',
        count: [1, 2],
      },
      {
        slot: 'SCARE',
        count: [1, 2],
      },
    ],
  },
  uniqueVariants: true,
});
