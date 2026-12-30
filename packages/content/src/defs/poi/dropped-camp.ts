import PoiType from '../../types/poi';

/** Where someone stopped for the night a few steps off the path and never packed up. */
export default PoiType.define({
  id: 'poi.dropped-camp',
  name: 'Abandoned Stop',
  zones: ['zone.campground-edge', 'zone.whispering-pines', 'zone.drowned-hollow'],
  weight: 2,
  radius: 3,
  minSpacing: 70,
  setting: 'DRY',
  placement: 'TRAILSIDE',
  parts: {
    group: 'dropped-camp',
    slots: [
      // Each of its parts stands tall enough to read from the path (#450).
      { slot: 'SHELTER', count: [1, 1] },
      { slot: 'BELONGINGS', count: [1, 2] },
      { slot: 'LOOT', count: [0, 1] },
    ],
  },
});
