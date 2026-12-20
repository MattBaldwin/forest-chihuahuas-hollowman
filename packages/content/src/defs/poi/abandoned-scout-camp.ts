import PoiType from '../../types/poi';

/** A scout troop's camp, everything still set out, the troop nowhere. */
export default PoiType.define({
  id: 'poi.abandoned-scout-camp',
  name: 'Abandoned Scout Camp',
  zones: ['zone.whispering-pines', 'zone.drowned-hollow'],
  weight: 3,
  radius: 15,
  minSpacing: 260,
  setting: 'DRY',
  parts: {
    group: 'abandoned-scout-camp',
    slots: [
      {
        slot: 'SHELTER',
        count: [1, 2],
      },
      {
        slot: 'BELONGINGS',
        count: [2, 4],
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
