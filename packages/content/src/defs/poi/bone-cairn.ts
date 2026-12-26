import PoiType from '../../types/poi';

/** Stones and bones piled as a marker, deep in the dead ground. */
export default PoiType.define({
  id: 'poi.bone-cairn',
  name: 'Bone Cairn',
  zones: ['zone.bone-orchard', 'zone.hollowheart'],
  // Hostile ground: entering it marks you (#51).
  mark: 3,
  weight: 2,
  radius: 6,
  minSpacing: 180,
  setting: 'DRY',
  parts: {
    group: 'bone-cairn',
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
        count: [1, 1],
      },
    ],
  },
  uniqueVariants: false,
});
