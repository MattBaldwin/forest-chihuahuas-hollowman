import PoiType from '../../types/poi';

/** A family plot lost in the trees, the names worn off the stones. */
export default PoiType.define({
  id: 'poi.overgrown-grave-plot',
  name: 'Overgrown Grave Plot',
  zones: ['zone.drowned-hollow', 'zone.bone-orchard', 'zone.hollowheart'],
  weight: 2,
  radius: 8,
  minSpacing: 200,
  setting: 'DRY',
  parts: {
    group: 'overgrown-grave-plot',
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
