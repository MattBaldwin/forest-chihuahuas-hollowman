import PoiType from '../../types/poi';

/** Something beside the path that should not be there: toys set out in a row, a face in a trunk. */
export default PoiType.define({
  id: 'poi.wrong-thing',
  name: 'Something Wrong',
  zones: ['zone.campground-edge', 'zone.whispering-pines', 'zone.drowned-hollow'],
  weight: 1.5,
  radius: 2,
  minSpacing: 90,
  setting: 'DRY',
  placement: 'TRAILSIDE',
  parts: {
    group: 'wrong-thing',
    slots: [
      // Each of its parts stands tall enough to read from the path (#450).
      { slot: 'OCCUPANT', count: [1, 1] },
      { slot: 'SCARE', count: [1, 1] },
      { slot: 'BELONGINGS', count: [0, 1] },
    ],
  },
});
